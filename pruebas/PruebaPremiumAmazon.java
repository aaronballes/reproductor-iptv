package es.reproductor.iptv;

import android.os.Handler;

import com.amazon.device.iap.PurchasingService;
import com.amazon.device.iap.model.Product;
import com.amazon.device.iap.model.ProductDataResponse;
import com.amazon.device.iap.model.PurchaseResponse;
import com.amazon.device.iap.model.PurchaseUpdatesResponse;
import com.amazon.device.iap.model.Receipt;
import com.amazon.device.iap.model.RequestId;

import java.util.Arrays;
import java.util.Collections;

/** Premium.java de Amazon contra una tienda de Amazon de mentira (pruebas/premium-falso). No compra nada. */
public class PruebaPremiumAmazon extends AparatoPremium {
    private static final String SKU = "es.teleteca.app.premium";

    private static void nueva(double dias) {
        PurchasingService.reiniciar();
        instalar(dias);
    }

    private static Receipt recibo() {
        return new Receipt(SKU, false);
    }

    private static Receipt devuelto() {
        return new Receipt(SKU, true);
    }

    private static void compra(PurchaseResponse.RequestStatus s, Receipt r) {
        PurchasingService.oyente.onPurchaseResponse(new PurchaseResponse(s, r));
        Handler.pasar(100);
    }

    private static void compras(RequestId id, boolean mas, Receipt... r) {
        PurchasingService.oyente.onPurchaseUpdatesResponse(new PurchaseUpdatesResponse(id,
                PurchaseUpdatesResponse.RequestStatus.SUCCESSFUL, Arrays.asList(r), mas));
    }

    private static void comprasMal() {
        PurchasingService.oyente.onPurchaseUpdatesResponse(new PurchaseUpdatesResponse(PurchasingService.ultimo,
                PurchaseUpdatesResponse.RequestStatus.FAILED, null, false));
    }

    private static void precio(String p) {
        PurchasingService.oyente.onProductDataResponse(p == null
                ? new ProductDataResponse(ProductDataResponse.RequestStatus.FAILED, null)
                : new ProductDataResponse(ProductDataResponse.RequestStatus.SUCCESSFUL, Collections.singletonMap(SKU, new Product(p))));
    }

    /** Abierta y con Amazon contestando que no hay compras. */
    private static void normal() {
        nueva(10);
        abrir();
        precio("4,99 €");
        compras(PurchasingService.ultimo, false);
    }

    public static void main(String[] args) {
        PurchasingService.reiniciar();
        prueba("Amazon");

        check("Amazon: el precio es el que da Amazon y se admiten las compras que aprueba un adulto", () -> {
            normal();
            return ver("precio").equals("4,99 €") && ver("tienda").equals("amazon") && PurchasingService.pendientes && !Premium.activo(app);
        });
        check("Amazon: comprar activa Premium, confirma la entrega y se acuerda", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.SUCCESSFUL, recibo());
            return PurchasingService.pagosAbiertos == 1 && PurchasingService.entregas == 1 && comprado()
                    && avisado("comprado").equals("true") && avisado("ocupado").isEmpty() && Boolean.TRUE.equals(guardado().get("comprado"));
        });
        check("Amazon: dos pulsaciones seguidas abren un solo pago", () -> {
            normal();
            premium.comprar();
            premium.comprar();
            return PurchasingService.pagosAbiertos == 1;
        });
        check("Amazon: cerrar la ventana de pago no enseña ningún error y se puede repetir", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.FAILED, null);
            boolean limpio = avisado("error").isEmpty() && avisado("ocupado").isEmpty() && !comprado();
            premium.comprar();
            return limpio && PurchasingService.pagosAbiertos == 2;
        });
        check("Amazon: si se vuelve del pago sin respuesta, el botón no se queda bloqueado", () -> {
            normal();
            premium.comprar();
            premium.repasar();
            premium.comprar();
            return PurchasingService.pagosAbiertos == 2;
        });
        check("Amazon: si no contesta a «Comprar», a los 20 segundos lo dice", () -> {
            normal();
            premium.comprar();
            Handler.pasar(21_000);
            return avisado("error").contains("no ha contestado") && avisado("ocupado").isEmpty();
        });
        check("Amazon: mientras su ventana de pago está delante no se queja", () -> {
            normal();
            premium.comprar();
            app.foco = false;
            Handler.pasar(120_000);
            return ver("error").isEmpty();
        });
        check("Amazon: si el precio no llega, se vuelve a pedir solo, pero no sin parar", () -> {
            nueva(10);
            abrir();
            int antes = PurchasingService.preguntasPrecio;
            precio(null);
            Handler.pasar(6_000);
            boolean otra = PurchasingService.preguntasPrecio == antes + 1;
            for (int i = 0; i < 20; i++) {
                precio(null);
                Handler.pasar(3_600_000);
            }
            precio("4,99 €");
            return otra && PurchasingService.preguntasPrecio < antes + 6 && avisado("precio").equals("4,99 €");
        });
        check("Amazon: producto que no se vende aquí: no echa la culpa a la conexión", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.INVALID_SKU, null);
            return ver("error").contains("no ofrece Premium");
        });
        check("Amazon: aparato sin cobros de Amazon: dice qué mirar", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.NOT_SUPPORTED, null);
            return ver("error").contains("tu cuenta de Amazon");
        });
        check("Amazon: «ya lo tienes» al comprar lo recupera", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.ALREADY_PURCHASED, null);
            compras(PurchasingService.ultimo, false, recibo());
            return comprado() && ver("ocupado").isEmpty() && ver("error").isEmpty();
        });
        check("Amazon: «ya lo tienes» pero la compra no sale: lo dice, sin dejarlo en silencio", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.ALREADY_PURCHASED, null);
            compras(PurchasingService.ultimo, false);
            return !comprado() && ver("error").contains("ya está comprado") && ver("ocupado").isEmpty();
        });
        check("Amazon: compra a la espera de un adulto: no activa nada y, al aprobarla, se activa", () -> {
            normal();
            premium.comprar();
            compra(PurchaseResponse.RequestStatus.PENDING, null);
            boolean espera = ver("pendiente").equals("true") && !comprado() && PurchasingService.entregas == 0 && avisado("ocupado").isEmpty();
            premium.repasar();
            compras(PurchasingService.ultimo, false, recibo());
            return espera && comprado() && ver("pendiente").equals("false") && PurchasingService.entregas == 1;
        });
        check("Amazon: si el adulto no la aprueba, «Ya lo he comprado» deja de esperarla", () -> {
            normal();
            compra(PurchaseResponse.RequestStatus.PENDING, null);
            restaurar();
            compras(PurchasingService.ultimo, false);
            return ver("pendiente").equals("false") && ver("aviso").contains("aprobada") && !comprado();
        });
        check("Amazon: una respuesta con error no quita Premium a quien pagó", () -> {
            nueva(10);
            guardado().put("comprado", true);
            abrir();
            comprasMal();
            return comprado();
        });
        check("Amazon: una respuesta vacía suelta tampoco lo quita", () -> {
            nueva(10);
            guardado().put("comprado", true);
            abrir();
            compras(PurchasingService.ultimo, false);
            premium.repasar();
            compras(PurchasingService.ultimo, false);
            return comprado();
        });
        check("Amazon: si lleva días diciendo que no hay compra (otra cuenta), se quita", () -> {
            nueva(10);
            guardado().put("comprado", true);
            abrir();
            compras(PurchasingService.ultimo, false);
            guardado().put("vacio", System.currentTimeMillis() - 3 * DIA - 1000);
            premium.repasar();
            compras(PurchasingService.ultimo, false);
            return !comprado() && avisado("comprado").equals("false");
        });
        check("Amazon: con el recibo devuelto se quita al momento", () -> {
            nueva(10);
            guardado().put("comprado", true);
            abrir();
            compras(PurchasingService.ultimo, false, devuelto());
            return !comprado();
        });
        check("Amazon: devuelto y comprado otra vez, vale", () -> {
            nueva(10);
            abrir();
            compras(PurchasingService.ultimo, false, devuelto(), recibo());
            return comprado();
        });
        check("Amazon: las compras repartidas en varias respuestas se leen enteras", () -> {
            nueva(10);
            abrir();
            boolean todas = PurchasingService.desdeElPrincipio;
            compras(PurchasingService.ultimo, true, recibo());
            boolean sigue = !PurchasingService.desdeElPrincipio;
            compras(PurchasingService.ultimo, false);
            return todas && sigue && comprado();
        });
        check("Amazon: una pregunta hecha antes de pagar no quita lo que se acaba de pagar", () -> {
            normal();
            premium.repasar();
            RequestId vieja = PurchasingService.ultimo;
            compra(PurchaseResponse.RequestStatus.SUCCESSFUL, recibo());
            compras(vieja, false);
            return comprado();
        });
        check("Amazon: «Ya lo he comprado» lo recupera", () -> {
            normal();
            restaurar();
            boolean mirando = avisado("ocupado").equals("restaurar");
            compras(PurchasingService.ultimo, false, recibo());
            return mirando && comprado() && avisado("ocupado").isEmpty();
        });
        check("Amazon: «Ya lo he comprado» sin compra dice que esa cuenta no la tiene", () -> {
            normal();
            restaurar();
            compras(PurchasingService.ultimo, false);
            return ver("aviso").contains("No hay ninguna compra") && ver("error").isEmpty() && ver("ocupado").isEmpty();
        });
        check("Amazon: «Ya lo he comprado» contesta también si se vuelve a la app mientras mira", () -> {
            normal();
            restaurar();
            premium.repasar();
            compras(PurchasingService.ultimo, false);
            return ver("aviso").contains("No hay ninguna compra") && ver("ocupado").isEmpty();
        });
        check("Amazon: «Ya lo he comprado» sin conexión, o sin respuesta, lo dice", () -> {
            normal();
            restaurar();
            comprasMal();
            boolean uno = ver("error").contains("no ha contestado") && ver("ocupado").isEmpty();
            restaurar();
            boolean limpio = ver("error").isEmpty();
            Handler.pasar(21_000);
            return uno && limpio && ver("error").contains("no ha contestado") && ver("ocupado").isEmpty();
        });
        check("Amazon: los mensajes también están en inglés", () -> {
            Textos.poner("en");
            normal();
            restaurar();
            compras(PurchasingService.ultimo, false);
            String uno = ver("aviso");
            restaurar();
            comprasMal();
            String dos = ver("error");
            Textos.poner("es");
            return uno.startsWith("There’s no") && dos.startsWith("Amazon didn’t");
        });
        fin();
    }
}
