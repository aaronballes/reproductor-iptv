package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.List;

/**
 * Premium en la versión de Google Play: un pago único que cobra Google. Los primeros 7 días desde
 * que se instala, la app va entera sin pagar ni pedir nada (no hay ningún cobro al acabar).
 *
 * El precio no está aquí: se pone en Play Console, en el producto PRODUCTO. La compra es de la
 * cuenta de Google, así que vale para todos sus aparatos y se recupera sola al abrir la app.
 * Se recuerda en el aparato para que también funcione sin conexión.
 */
final class Premium {
    /** Identificador del producto de pago único en Play Console. */
    private static final String PRODUCTO = "premium";
    private static final long PRUEBA_MS = 7L * 24 * 60 * 60 * 1000;
    private static final String PREFS = "premium";
    private static final String COMPRADO = "comprado";

    interface Aviso {
        /** Estado para la página (JSON de estado()). Puede llegar desde cualquier hilo. */
        void estado(String json);
    }

    private final Activity activity;
    private final Aviso aviso;
    private final BillingClient tienda;
    private volatile ProductDetails producto;
    private volatile ProductDetails.OneTimePurchaseOfferDetails oferta;
    /** Pago empezado que Google aún no ha confirmado (en efectivo, por ejemplo). */
    private volatile boolean pendiente;
    private volatile String error = "";

    Premium(Activity activity, Aviso aviso) {
        this.activity = activity;
        this.aviso = aviso;
        tienda = BillingClient.newBuilder(activity)
                .setListener(this::compraCambiada)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        tienda.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() != BillingResponseCode.OK) return;
                pedirProducto(false);
                repasar();
            }

            @Override
            public void onBillingServiceDisconnected() {
                // Se vuelve a conectar sola la próxima vez que haga falta.
            }
        });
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
        ProductDetails.OneTimePurchaseOfferDetails o = oferta;
        try {
            return new JSONObject()
                    .put("tienda", "google")
                    .put("comprado", comprado(activity))
                    .put("hasta", finPrueba(activity))
                    .put("precio", o == null ? "" : o.getFormattedPrice())
                    .put("pendiente", pendiente)
                    .put("error", error)
                    .toString();
        } catch (JSONException e) {
            return "";
        }
    }

    private void avisar(String mensaje) {
        error = mensaje;
        aviso.estado(estado());
    }

    /** Pregunta a Google el precio y, si se ha pulsado «Comprar», abre el pago al recibirlo. */
    private void pedirProducto(boolean abrirPago) {
        QueryProductDetailsParams que = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(QueryProductDetailsParams.Product.newBuilder()
                        .setProductId(PRODUCTO)
                        .setProductType(BillingClient.ProductType.INAPP)
                        .build()))
                .build();
        tienda.queryProductDetailsAsync(que, (r, productos) -> {
            if (r.getResponseCode() == BillingResponseCode.OK && !productos.getProductDetailsList().isEmpty()) {
                ProductDetails p = productos.getProductDetailsList().get(0);
                List<ProductDetails.OneTimePurchaseOfferDetails> ofertas = p.getOneTimePurchaseOfferDetailsList();
                if (ofertas != null && !ofertas.isEmpty()) {
                    producto = p;
                    oferta = ofertas.get(0);
                }
            }
            if (!abrirPago) avisar(error);
            else if (oferta != null) activity.runOnUiThread(this::abrirPago);
            else avisar(Textos.t("No se ha podido abrir el pago. Revisa la conexión y que tengas una cuenta de Google en este aparato, y vuelve a intentarlo."));
        });
    }

    /** Botón «Comprar»: abre la ventana de pago de Google. */
    void comprar() {
        error = "";
        if (oferta != null) activity.runOnUiThread(this::abrirPago);
        else pedirProducto(true);
    }

    private void abrirPago() {
        BillingFlowParams.ProductDetailsParams.Builder p = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(producto);
        String token = oferta.getOfferToken();
        if (token != null && !token.isEmpty()) p.setOfferToken(token);
        BillingResult r = tienda.launchBillingFlow(activity, BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(p.build()))
                .build());
        if (r.getResponseCode() == BillingResponseCode.ITEM_ALREADY_OWNED) repasar();
        else if (r.getResponseCode() != BillingResponseCode.OK) {
            avisar(Textos.t("Google Play no ha podido abrir el pago. Vuelve a intentarlo en un momento."));
        }
    }

    private void compraCambiada(BillingResult r, List<Purchase> compras) {
        int code = r.getResponseCode();
        if (code == BillingResponseCode.OK && compras != null) {
            error = "";
            // Aquí solo llega lo que se acaba de comprar: nunca quita lo que ya se tenía.
            anotar(compras, false);
        } else if (code == BillingResponseCode.ITEM_ALREADY_OWNED) {
            repasar();
        } else if (code != BillingResponseCode.USER_CANCELED) {
            avisar(Textos.t("No se ha podido completar la compra y no se ha activado Premium. Vuelve a intentarlo en un momento."));
        }
    }

    /** Pregunta a Google qué tiene comprado esta cuenta (al abrir la app y al volver a ella). */
    void repasar() {
        if (!tienda.isReady()) return;
        tienda.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                (r, compras) -> {
                    // Si Google no contesta, se queda como estaba.
                    if (r.getResponseCode() == BillingResponseCode.OK) anotar(compras, true);
                });
    }

    /** completa: están todas las compras de la cuenta, así que si falta Premium es que se ha devuelto. */
    private void anotar(List<Purchase> compras, boolean completa) {
        boolean pagado = false;
        boolean espera = false;
        for (Purchase c : compras) {
            boolean esPremium = false;
            for (Purchase.Product p : c.getProductsList()) esPremium |= PRODUCTO.equals(p.getProductId());
            if (!esPremium) continue;
            if (c.getPurchaseState() == Purchase.PurchaseState.PENDING) espera = true;
            if (c.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
            pagado = true;
            // Si no se confirma en 3 días, Google devuelve el dinero.
            if (!c.isAcknowledged()) {
                tienda.acknowledgePurchase(
                        AcknowledgePurchaseParams.newBuilder().setPurchaseToken(c.getPurchaseToken()).build(),
                        r -> { });
            }
        }
        pendiente = espera && !pagado;
        if (pagado || completa) prefs(activity).edit().putBoolean(COMPRADO, pagado).apply();
        avisar(error);
    }

    void cerrar() {
        tienda.endConnection();
    }
}
