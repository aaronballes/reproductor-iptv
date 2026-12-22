package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;

import com.amazon.device.iap.PurchasingListener;
import com.amazon.device.iap.PurchasingService;
import com.amazon.device.iap.model.FulfillmentResult;
import com.amazon.device.iap.model.Product;
import com.amazon.device.iap.model.ProductDataResponse;
import com.amazon.device.iap.model.PurchaseResponse;
import com.amazon.device.iap.model.PurchaseUpdatesResponse;
import com.amazon.device.iap.model.Receipt;
import com.amazon.device.iap.model.RequestId;
import com.amazon.device.iap.model.UserDataResponse;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;

/**
 * Premium en la versión de Amazon: lo mismo que en la de Google Play (src/play), pero el pago único
 * lo cobra Amazon. Los primeros 7 días desde que se instala, la app va entera sin pagar ni pedir
 * nada (no hay ningún cobro al acabar).
 *
 * El precio no está aquí: se pone en la consola de Amazon, en el producto PRODUCTO. La compra es de
 * la cuenta de Amazon, así que vale para todos sus aparatos y se recupera sola al abrir la app.
 * Se recuerda en el aparato para que también funcione sin conexión.
 */
final class Premium {
    /** SKU del producto (de tipo «entitlement») en Amazon. No se puede repetir en otra app de la cuenta. */
    private static final String PRODUCTO = "es.teleteca.app.premium";
    private static final long PRUEBA_MS = 7L * 24 * 60 * 60 * 1000;
    private static final String PREFS = "premium";
    private static final String COMPRADO = "comprado";

    interface Aviso {
        /** Estado para la página (JSON de estado()). Puede llegar desde cualquier hilo. */
        void estado(String json);
    }

    private final Activity activity;
    private final Aviso aviso;
    private volatile String precio = "";
    /** Compra pedida desde el perfil de un niño, a la espera de que la apruebe un adulto. */
    private volatile boolean pendiente;
    private volatile String error = "";
    /** Último repaso pedido: las respuestas de los anteriores ya no cuentan. */
    private RequestId repaso;
    private boolean pagadoEnRepaso;
    private boolean cerrado;

    Premium(Activity activity, Aviso aviso) {
        this.activity = activity;
        this.aviso = aviso;
        PurchasingService.registerListener(activity.getApplicationContext(), new Oyente());
        PurchasingService.enablePendingPurchases();
        // Las compras las repasa MainActivity.onResume, que llega justo después.
    }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean comprado(Context c) {
        return prefs(c).getBoolean(COMPRADO, false);
    }

    /** Hasta cuándo dura la prueba: 7 días desde que se instaló la app. */
    private static long finPrueba(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).firstInstallTime + PRUEBA_MS;
        } catch (Exception e) {
            return 0;
        }
    }

    /** ¿Se puede usar ahora lo de Premium? (Comprado o en los días de prueba.) */
    static boolean activo(Context c) {
        return comprado(c) || System.currentTimeMillis() < finPrueba(c);
    }

    /** {tienda, comprado, hasta (fin de la prueba, en ms), precio, pendiente, error} */
    String estado() {
        try {
            return new JSONObject()
                    .put("tienda", "amazon")
                    .put("comprado", comprado(activity))
                    .put("hasta", finPrueba(activity))
                    .put("precio", precio)
                    .put("pendiente", pendiente)
                    .put("error", error)
                    .toString();
        } catch (JSONException e) {
            return "";
        }
    }

    private void avisar(String mensaje) {
        error = mensaje;
        if (!cerrado) aviso.estado(estado());
    }

    private void guardar(boolean si) {
        prefs(activity).edit().putBoolean(COMPRADO, si).apply();
        if (si) pendiente = false;
    }

    /** Botón «Comprar»: abre la ventana de pago de Amazon. */
    void comprar() {
        error = "";
        activity.runOnUiThread(() -> PurchasingService.purchase(PRODUCTO));
    }

    /** Pregunta a Amazon el precio y qué tiene comprado esta cuenta (al abrir la app y al volver a ella). */
    void repasar() {
        if (precio.isEmpty()) PurchasingService.getProductData(Collections.singleton(PRODUCTO));
        pagadoEnRepaso = false;
        // true: todas las compras y no solo las nuevas. Así se nota también si se ha devuelto.
        repaso = PurchasingService.getPurchaseUpdates(true);
    }

    void cerrar() {
        cerrado = true;
    }

    /** ¿Es una compra de Premium que sigue valiendo? */
    private static boolean vale(Receipt r) {
        return r != null && PRODUCTO.equals(r.getSku()) && !r.isCanceled();
    }

    /** Las respuestas de Amazon. Llegan siempre en el hilo principal. */
    private final class Oyente implements PurchasingListener {
        @Override
        public void onUserDataResponse(UserDataResponse r) {
        }

        @Override
        public void onProductDataResponse(ProductDataResponse r) {
            if (r.getRequestStatus() != ProductDataResponse.RequestStatus.SUCCESSFUL) return;
            Product p = r.getProductData().get(PRODUCTO);
            if (p == null || p.getPrice() == null) return;
            precio = p.getPrice();
            avisar(error);
        }

        @Override
        public void onPurchaseResponse(PurchaseResponse r) {
            switch (r.getRequestStatus()) {
                case SUCCESSFUL:
                    if (vale(r.getReceipt())) {
                        // Un repaso pedido antes de pagar no sabe nada de esta compra.
                        repaso = null;
                        guardar(true);
                        // Si no se confirma la entrega, Amazon puede devolver el dinero.
                        PurchasingService.notifyFulfillment(r.getReceipt().getReceiptId(), FulfillmentResult.FULFILLED);
                    }
                    avisar("");
                    break;
                case ALREADY_PURCHASED:
                    repasar();
                    break;
                case PENDING:
                    pendiente = true;
                    avisar("");
                    break;
                case INVALID_SKU:
                case NOT_SUPPORTED:
                    avisar(Textos.t("Amazon no ha podido abrir el pago. Revisa la conexión y que este aparato tenga tu cuenta de Amazon, y vuelve a intentarlo."));
                    break;
                default:
                    // Amazon contesta lo mismo si falla que si se cierra la ventana sin pagar, y si
                    // falla ya lo explica ella: aquí no se enseña ningún error.
                    avisar("");
            }
        }

        @Override
        public void onPurchaseUpdatesResponse(PurchaseUpdatesResponse r) {
            if (repaso == null || !repaso.equals(r.getRequestId())) return;
            // Si Amazon no contesta, se queda como estaba.
            if (r.getRequestStatus() != PurchaseUpdatesResponse.RequestStatus.SUCCESSFUL) return;
            for (Receipt c : r.getReceipts()) {
                if (!vale(c)) continue;
                pagadoEnRepaso = true;
                PurchasingService.notifyFulfillment(c.getReceiptId(), FulfillmentResult.FULFILLED);
            }
            if (r.hasMore()) {
                repaso = PurchasingService.getPurchaseUpdates(false);
                return;
            }
            guardar(pagadoEnRepaso);
            avisar(error);
        }
    }
}
