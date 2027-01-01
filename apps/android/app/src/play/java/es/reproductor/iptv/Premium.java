package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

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
 * Se recuerda en el aparato (PremiumGuardado) para que también funcione sin conexión.
 *
 * Cada petición a Google contesta siempre, aunque sea para decir que no hay conexión: la librería se
 * vuelve a conectar sola y se rinde a los 30 segundos. Todo lo que cambia aquí, en el hilo principal.
 */
final class Premium {
    /** Identificador del producto de pago único en Play Console. */
    private static final String PRODUCTO = "premium";
    private static final String COMPRAR = "comprar";
    private static final String RESTAURAR = "restaurar";
    /** Esperas para volver a pedir el precio si no llega, y para volver a confirmar una compra. */
    private static final long[] ESPERAS_PRECIO = {5_000, 20_000, 60_000};
    private static final long[] ESPERAS_CONFIRMAR = {2_000, 4_000, 8_000, 30_000};

    interface Aviso {
        /** Estado para la página (JSON de estado()). Puede llegar desde cualquier hilo. */
        void estado(String json);
    }

    private final Activity activity;
    private final Aviso aviso;
    private final BillingClient tienda;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private volatile ProductDetails producto;
    private volatile ProductDetails.OneTimePurchaseOfferDetails oferta;
    /** Pago empezado que Google aún no ha confirmado (en efectivo, por ejemplo). */
    private volatile boolean pendiente;
    /** Lo que se está haciendo ahora (COMPRAR o RESTAURAR), para no hacerlo dos veces; vacío si nada. */
    private volatile String ocupado = "";
    private volatile String error = "";
    /** Lo que se ha encontrado al restaurar la compra, si no es un error. */
    private volatile String resultado = "";
    private boolean pidiendoPrecio;
    private int intentoPrecio;
    /** La ventana de pago de Google se ha abierto. */
    private boolean ventana;
    private boolean confirmando;
    private volatile boolean cerrado;

    Premium(Activity activity, Aviso aviso) {
        this.activity = activity;
        this.aviso = aviso;
        tienda = BillingClient.newBuilder(activity)
                .setListener((r, compras) -> activity.runOnUiThread(() -> compraCambiada(r, compras)))
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        tienda.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult r) {
                // Aunque haya fallado: cada petición vuelve a intentar conectarse.
                activity.runOnUiThread(Premium.this::ponerAlDia);
            }

            @Override
            public void onBillingServiceDisconnected() {
                // Se vuelve a conectar sola la próxima vez que haga falta.
            }
        });
    }

    /** ¿Se puede usar ahora lo de Premium? (Comprado o en los días de prueba.) */
    static boolean activo(Context c) {
        return PremiumGuardado.activo(c);
    }

    /** {tienda, comprado, hasta (fin de la prueba, en ms), precio, pendiente, ocupado, aviso, error} */
    String estado() {
        ProductDetails.OneTimePurchaseOfferDetails o = oferta;
        try {
            return new JSONObject()
                    .put("tienda", "google")
                    .put("comprado", PremiumGuardado.comprado(activity))
                    .put("hasta", PremiumGuardado.finPrueba(activity))
                    .put("precio", o == null ? "" : o.getFormattedPrice())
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
        ocupado = "";
        this.error = error;
        this.resultado = resultado;
        avisar();
    }

    private void empezar(String que) {
        acabar("", "");
        ocupado = que;
        avisar();
    }

    /** Pregunta a Google el precio y, si se ha pulsado «Comprar», abre el pago al recibirlo. */
    private void pedirProducto(boolean abrirPago) {
        if (pidiendoPrecio && !abrirPago) return;
        pidiendoPrecio = true;
        QueryProductDetailsParams que = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(QueryProductDetailsParams.Product.newBuilder()
                        .setProductId(PRODUCTO)
                        .setProductType(BillingClient.ProductType.INAPP)
                        .build()))
                .build();
        tienda.queryProductDetailsAsync(que, (r, productos) -> activity.runOnUiThread(() -> {
            pidiendoPrecio = false;
            if (cerrado) return;
            int code = r.getResponseCode();
            if (code == BillingResponseCode.OK) {
                producto = null;
                oferta = null;
                if (!productos.getProductDetailsList().isEmpty()) {
                    ProductDetails p = productos.getProductDetailsList().get(0);
                    List<ProductDetails.OneTimePurchaseOfferDetails> ofertas = p.getOneTimePurchaseOfferDetailsList();
                    if (ofertas != null && !ofertas.isEmpty()) {
                        producto = p;
                        oferta = ofertas.get(0);
                    }
                }
            } else if (oferta == null && intentoPrecio < ESPERAS_PRECIO.length) {
                handler.postDelayed(() -> {
                    if (oferta == null) pedirProducto(false);
                }, ESPERAS_PRECIO[intentoPrecio++]);
            }
            if (!abrirPago) avisar();
            else if (oferta != null) abrirPago();
            else acabar(textoError(code == BillingResponseCode.OK ? BillingResponseCode.ITEM_UNAVAILABLE : code), "");
        }));
    }

    /** Botón «Comprar»: abre la ventana de pago de Google. */
    void comprar() {
        activity.runOnUiThread(() -> {
            if (!ocupado.isEmpty() || PremiumGuardado.comprado(activity)) {
                avisar();
                return;
            }
            empezar(COMPRAR);
            // Se vuelve a pedir el producto: con uno guardado de hace tiempo, Google puede no abrir el pago.
            pedirProducto(true);
        });
    }

    /** Botón «Ya lo he comprado»: pregunta a Google y dice siempre qué ha encontrado. */
    void restaurar() {
        activity.runOnUiThread(() -> {
            if (!ocupado.isEmpty()) return;
            empezar(RESTAURAR);
            mirarCompras(RESTAURAR);
        });
    }

    private void abrirPago() {
        if (activity.isFinishing()) {
            acabar("", "");
            return;
        }
        BillingFlowParams.ProductDetailsParams.Builder p = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(producto);
        String token = oferta.getOfferToken();
        if (token != null && !token.isEmpty()) p.setOfferToken(token);
        ventana = true;
        BillingResult r = tienda.launchBillingFlow(activity, BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(p.build()))
                .build());
        if (r.getResponseCode() != BillingResponseCode.OK) compraCambiada(r, null);
    }

    private void compraCambiada(BillingResult r, List<Purchase> compras) {
        if (cerrado) return;
        ventana = false;
        int code = r.getResponseCode();
        if (code == BillingResponseCode.OK) {
            // Aquí solo llega lo que se acaba de comprar: nunca quita lo que ya se tenía.
            if (compras != null) anotar(compras, false);
            if (COMPRAR.equals(ocupado)) acabar("", "");
            else avisar();
        } else if (code == BillingResponseCode.ITEM_ALREADY_OWNED) {
            // Ya estaba pagado: se recupera y, si Google aún no lo enseña, se dice.
            ocupado = COMPRAR;
            mirarCompras(COMPRAR);
        } else {
            acabar(code == BillingResponseCode.USER_CANCELED ? "" : textoError(code), "");
            // Con un corte a medias, el pago puede haberse hecho.
            if (code != BillingResponseCode.USER_CANCELED) mirarCompras("");
        }
    }

    private static String textoError(int code) {
        switch (code) {
            case BillingResponseCode.NETWORK_ERROR:
            case BillingResponseCode.SERVICE_DISCONNECTED:
            case BillingResponseCode.SERVICE_UNAVAILABLE:
            case BillingResponseCode.SERVICE_TIMEOUT:
                return Textos.t("No se ha podido conectar con Google Play. Revisa la conexión y vuelve a intentarlo.");
            case BillingResponseCode.BILLING_UNAVAILABLE:
            case BillingResponseCode.FEATURE_NOT_SUPPORTED:
                return Textos.t("Google Play no puede cobrar en este aparato. Abre Play Store, mira que tengas una cuenta puesta, un método de pago y la tienda al día, y vuelve a intentarlo.");
            case BillingResponseCode.ITEM_UNAVAILABLE:
                return Textos.t("Google Play no ofrece Premium ahora mismo para tu cuenta o tu país. Vuelve a intentarlo más tarde.");
            default:
                return Textos.t("No se ha podido completar la compra y no se ha activado Premium. Vuelve a intentarlo en un momento.");
        }
    }

    /** Al abrir la app y al volver a ella: qué tiene comprado esta cuenta y, si falta, el precio. */
    void repasar() {
        // Se ha vuelto de la ventana de pago: aunque Google no diga nada, se puede pulsar otra vez.
        if (ventana) {
            ventana = false;
            if (COMPRAR.equals(ocupado)) ocupado = "";
            avisar();
        }
        intentoPrecio = 0;
        ponerAlDia();
    }

    private void ponerAlDia() {
        if (cerrado) return;
        if (oferta == null) pedirProducto(false);
        mirarCompras("");
    }

    /**
     * Pregunta a Google qué tiene comprado esta cuenta. para: RESTAURAR o COMPRAR (Google ha dicho que
     * ya estaba comprado) si alguien espera la respuesta; vacío si es solo para estar al día.
     */
    private void mirarCompras(String para) {
        tienda.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                (r, compras) -> activity.runOnUiThread(() -> {
                    if (cerrado) return;
                    int code = r.getResponseCode();
                    boolean pagado = false;
                    // Si Google no contesta, se queda como estaba.
                    if (code == BillingResponseCode.OK) pagado = anotar(compras, true);
                    if (para.isEmpty() || !para.equals(ocupado)) avisar();
                    else if (pagado) acabar("", "");
                    else if (code != BillingResponseCode.OK) acabar(textoError(code), "");
                    else if (pendiente) acabar("", Textos.t("Mirado ahora mismo: el pago sigue sin confirmar."));
                    else if (COMPRAR.equals(para)) acabar(Textos.t("Google Play dice que Premium ya está comprado, pero todavía no lo confirma. Espera un minuto y pulsa «Ya lo he comprado»."), "");
                    else acabar("", Textos.t("No hay ninguna compra de Premium en la cuenta de Google Play de este aparato. Si lo compraste con otra cuenta, ponla en Play Store y vuelve a intentarlo."));
                }));
    }

    /** completa: están todas las compras de la cuenta. Devuelve si Premium está pagado. */
    private boolean anotar(List<Purchase> compras, boolean completa) {
        boolean pagado = false;
        boolean espera = false;
        for (Purchase c : compras) {
            boolean esPremium = false;
            for (Purchase.Product p : c.getProductsList()) esPremium |= PRODUCTO.equals(p.getProductId());
            if (!esPremium) continue;
            if (c.getPurchaseState() == Purchase.PurchaseState.PENDING) espera = true;
            if (c.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
            pagado = true;
            if (!c.isAcknowledged()) confirmar(c.getPurchaseToken(), 0);
        }
        pendiente = espera && !pagado;
        if (pagado) {
            PremiumGuardado.comprar(activity);
            error = "";
            resultado = "";
        } else if (completa) {
            PremiumGuardado.noEncontrada(activity);
        }
        return pagado;
    }

    /**
     * Confirma a Google que Premium se ha entregado: si no, a los 3 días devuelve el dinero. Si falla,
     * se repite; y si tampoco, otra vez al volver a la app, porque la compra sigue saliendo sin confirmar.
     */
    private void confirmar(String token, int intento) {
        if (cerrado || (confirmando && intento == 0)) return;
        confirmando = true;
        tienda.acknowledgePurchase(
                AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build(),
                r -> activity.runOnUiThread(() -> {
                    if (r.getResponseCode() == BillingResponseCode.OK || intento == ESPERAS_CONFIRMAR.length) confirmando = false;
                    else handler.postDelayed(() -> confirmar(token, intento + 1), ESPERAS_CONFIRMAR[intento]);
                }));
    }

    void cerrar() {
        cerrado = true;
        handler.removeCallbacksAndMessages(null);
        tienda.endConnection();
    }
}
