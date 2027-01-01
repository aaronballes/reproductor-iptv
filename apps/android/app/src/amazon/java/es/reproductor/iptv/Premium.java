package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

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
 * Se recuerda en el aparato (PremiumGuardado) para que también funcione sin conexión.
 */
final class Premium {
    /** SKU del producto (de tipo «entitlement») en Amazon. No se puede repetir en otra app de la cuenta. */
    private static final String PRODUCTO = "es.teleteca.app.premium";
    private static final String COMPRAR = "comprar";
    private static final String RESTAURAR = "restaurar";
    /** Esperas para volver a pedir el precio si no llega. */
    private static final long[] ESPERAS_PRECIO = {5_000, 20_000, 60_000};
    /** Amazon no promete contestar siempre: pasado esto se dice, para que nadie se quede esperando. */
    private static final long ESPERA_MS = 20_000;

    interface Aviso {
        /** Estado para la página (JSON de estado()). Puede llegar desde cualquier hilo. */
        void estado(String json);
    }

    private final Activity activity;
    private final Aviso aviso;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private volatile String precio = "";
    private int intentoPrecio;
    /** Compra pedida desde el perfil de un niño, a la espera de que la apruebe un adulto. */
    private volatile boolean pendiente;
    /** Lo que se está haciendo ahora (COMPRAR o RESTAURAR), para no hacerlo dos veces; vacío si nada. */
    private volatile String ocupado = "";
    private volatile String error = "";
    /** Lo que se ha encontrado al restaurar la compra, si no es un error. */
    private volatile String resultado = "";
    /** Último repaso pedido: las respuestas de los anteriores ya no cuentan. */
    private RequestId repaso;
    private boolean pagadoEnRepaso;
    private boolean devueltoEnRepaso;
    /** El repaso en marcha es por esto (COMPRAR si Amazon ha dicho que ya estaba comprado). */
    private String repasoPara = "";
    private volatile boolean cerrado;

    private final Runnable sinRespuesta = this::sinRespuesta;
    private final Runnable pedirPrecio = this::pedirPrecio;

    Premium(Activity activity, Aviso aviso) {
        this.activity = activity;
        this.aviso = aviso;
        PurchasingService.registerListener(activity.getApplicationContext(), new Oyente());
        PurchasingService.enablePendingPurchases();
        // Las compras las repasa MainActivity.onResume, que llega justo después.
    }

    /** ¿Se puede usar ahora lo de Premium? (Comprado o en los días de prueba.) */
    static boolean activo(Context c) {
        return PremiumGuardado.activo(c);
    }

    /** {tienda, comprado, hasta (fin de la prueba, en ms), precio, pendiente, ocupado, aviso, error} */
    String estado() {
        try {
            return new JSONObject()
                    .put("tienda", "amazon")
                    .put("comprado", PremiumGuardado.comprado(activity))
                    .put("hasta", PremiumGuardado.finPrueba(activity))
                    .put("precio", precio)
                    .put("pendiente", pendiente)
                    .put("ocupado", ocupado)
                    .put("aviso", resultado)
                    .put("error", error)
                    .toString();
        } catch (JSONException e) {
            return "";
        }
    }

    private void avisar() {
        if (!cerrado) aviso.estado(estado());
    }

    /** Ha acabado lo que se estaba haciendo: con un error, con algo que contar o con nada. */
    private void acabar(String error, String resultado) {
        handler.removeCallbacks(sinRespuesta);
        ocupado = "";
        repasoPara = "";
        this.error = error;
        this.resultado = resultado;
        avisar();
    }

    private void empezar(String que) {
        acabar("", "");
        ocupado = que;
        avisar();
        handler.postDelayed(sinRespuesta, ESPERA_MS);
    }

    private void sinRespuesta() {
        if (cerrado || ocupado.isEmpty()) return;
        // Comprando sin que la app tenga el foco: delante está la ventana de Amazon.
        if (COMPRAR.equals(ocupado) && repasoPara.isEmpty() && !activity.hasWindowFocus()) return;
        acabar(Textos.t("Amazon no ha contestado. Revisa la conexión y que este aparato tenga tu cuenta de Amazon, y vuelve a intentarlo."), "");
    }

    private void pagado() {
        PremiumGuardado.comprar(activity);
        pendiente = false;
        error = "";
        resultado = "";
    }

    /** Botón «Comprar»: abre la ventana de pago de Amazon. */
    void comprar() {
        activity.runOnUiThread(() -> {
            if (!ocupado.isEmpty() || PremiumGuardado.comprado(activity)) {
                avisar();
                return;
            }
            empezar(COMPRAR);
            PurchasingService.purchase(PRODUCTO);
        });
    }

    /** Botón «Ya lo he comprado»: pregunta a Amazon y dice siempre qué ha encontrado. */
    void restaurar() {
        activity.runOnUiThread(() -> {
            if (!ocupado.isEmpty()) return;
            empezar(RESTAURAR);
            mirarCompras(RESTAURAR);
        });
    }

    /** Pregunta a Amazon el precio y qué tiene comprado esta cuenta (al abrir la app y al volver a ella). */
    void repasar() {
        // Se ha vuelto de la ventana de pago: aunque Amazon no diga nada, se puede pulsar otra vez.
        if (COMPRAR.equals(ocupado) && repasoPara.isEmpty()) acabar("", "");
        intentoPrecio = 0;
        pedirPrecio();
        mirarCompras(repasoPara);
    }

    private void pedirPrecio() {
        handler.removeCallbacks(pedirPrecio);
        if (!cerrado && precio.isEmpty()) PurchasingService.getProductData(Collections.singleton(PRODUCTO));
    }

    private void mirarCompras(String para) {
        repasoPara = para;
        pagadoEnRepaso = false;
        devueltoEnRepaso = false;
        // true: todas las compras y no solo las nuevas. Así se nota también si se ha devuelto.
        repaso = PurchasingService.getPurchaseUpdates(true);
    }

    void cerrar() {
        cerrado = true;
        handler.removeCallbacksAndMessages(null);
    }

    /** Las respuestas de Amazon. Llegan siempre en el hilo principal. */
    private final class Oyente implements PurchasingListener {
        @Override
        public void onUserDataResponse(UserDataResponse r) {
        }

        @Override
        public void onProductDataResponse(ProductDataResponse r) {
            Product p = r.getRequestStatus() == ProductDataResponse.RequestStatus.SUCCESSFUL
                    ? r.getProductData().get(PRODUCTO) : null;
            if (p == null || p.getPrice() == null) {
                if (!cerrado && precio.isEmpty() && intentoPrecio < ESPERAS_PRECIO.length) {
                    handler.removeCallbacks(pedirPrecio);
                    handler.postDelayed(pedirPrecio, ESPERAS_PRECIO[intentoPrecio++]);
                }
                return;
            }
            precio = p.getPrice();
            avisar();
        }

        @Override
        public void onPurchaseResponse(PurchaseResponse r) {
            switch (r.getRequestStatus()) {
                case SUCCESSFUL:
                    Receipt recibo = r.getReceipt();
                    if (recibo != null && PRODUCTO.equals(recibo.getSku()) && !recibo.isCanceled()) {
                        // Un repaso pedido antes de pagar no sabe nada de esta compra.
                        repaso = null;
                        pagado();
                        // Si no se confirma la entrega, Amazon puede devolver el dinero.
                        PurchasingService.notifyFulfillment(recibo.getReceiptId(), FulfillmentResult.FULFILLED);
                    }
                    acabar("", "");
                    break;
                case ALREADY_PURCHASED:
                    // Ya estaba pagado: se recupera y, si Amazon aún no lo enseña, se dice.
                    empezar(COMPRAR);
                    mirarCompras(COMPRAR);
                    break;
                case PENDING:
                    pendiente = true;
                    acabar("", "");
                    break;
                case INVALID_SKU:
                    acabar(Textos.t("Amazon no ofrece Premium ahora mismo para tu cuenta o tu país. Vuelve a intentarlo más tarde."), "");
                    break;
                case NOT_SUPPORTED:
                    acabar(Textos.t("Amazon no ha podido abrir el pago. Revisa la conexión y que este aparato tenga tu cuenta de Amazon, y vuelve a intentarlo."), "");
                    break;
                default:
                    // Amazon contesta lo mismo si falla que si se cierra la ventana sin pagar, y si
                    // falla ya lo explica ella: aquí no se enseña ningún error.
                    acabar("", "");
            }
        }

        @Override
        public void onPurchaseUpdatesResponse(PurchaseUpdatesResponse r) {
            if (repaso == null || !repaso.equals(r.getRequestId())) return;
            String para = repasoPara;
            // Si Amazon no contesta, se queda como estaba.
            if (r.getRequestStatus() != PurchaseUpdatesResponse.RequestStatus.SUCCESSFUL) {
                if (!para.isEmpty()) {
                    acabar(Textos.t("Amazon no ha contestado. Revisa la conexión y que este aparato tenga tu cuenta de Amazon, y vuelve a intentarlo."), "");
                }
                return;
            }
            for (Receipt c : r.getReceipts()) {
                if (c == null || !PRODUCTO.equals(c.getSku())) continue;
                if (c.isCanceled()) {
                    devueltoEnRepaso = true;
                    continue;
                }
                pagadoEnRepaso = true;
                PurchasingService.notifyFulfillment(c.getReceiptId(), FulfillmentResult.FULFILLED);
            }
            if (r.hasMore()) {
                repaso = PurchasingService.getPurchaseUpdates(false);
                return;
            }
            if (pagadoEnRepaso) pagado();
            else if (devueltoEnRepaso) PremiumGuardado.quitar(activity);
            else PremiumGuardado.noEncontrada(activity);

            if (para.isEmpty()) avisar();
            else if (pagadoEnRepaso) acabar("", "");
            else if (COMPRAR.equals(para)) {
                acabar(Textos.t("Amazon dice que Premium ya está comprado, pero todavía no lo confirma. Espera un minuto y pulsa «Ya lo he comprado»."), "");
            } else if (pendiente) {
                // No avisa si el adulto dice que no: se deja de esperar y, si la aprueba, llega sola.
                pendiente = false;
                acabar("", Textos.t("Amazon todavía no tiene aprobada la compra. Si un adulto la aprueba, Premium se activará al volver a abrir la app."));
            } else {
                acabar("", Textos.t("No hay ninguna compra de Premium en la cuenta de Amazon de este aparato. Si lo compraste con otra cuenta, ponla en los ajustes del aparato y vuelve a intentarlo."));
            }
        }
    }
}
