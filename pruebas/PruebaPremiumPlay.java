package es.reproductor.iptv;

import android.os.Handler;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.Purchase.PurchaseState;

/** Premium.java de Google Play contra un Google Play de mentira (pruebas/premium-falso). No compra nada. */
public class PruebaPremiumPlay extends AparatoPremium {
    private static Purchase compra(int estado) {
        return new Purchase("premium", estado);
    }

    private static void nueva(double dias) {
        BillingClient.reiniciar();
        instalar(dias);
    }

    /** Google cobra y avisa. */
    private static void pagar() {
        Purchase c = compra(PurchaseState.PURCHASED);
        BillingClient.cuenta.add(c);
        BillingClient.avisar(BillingResponseCode.OK, c);
        Handler.pasar(100);
    }

    public static void main(String[] args) {
        BillingClient.reiniciar();
        prueba("Play");

        check("Play: el precio es el que da Google", () -> {
            nueva(10);
            abrir();
            return ver("precio").equals("4,99 €") && ver("tienda").equals("google") && !Premium.activo(app);
        });
        check("Play: comprar activa Premium, lo confirma a Google y se acuerda", () -> {
            nueva(10);
            abrir();
            premium.comprar();
            Handler.pasar(100);
            pagar();
            return BillingClient.pagosAbiertos == 1 && comprado() && avisado("comprado").equals("true") && avisado("ocupado").isEmpty()
                    && BillingClient.confirmaciones == 1 && BillingClient.cuenta.get(0).confirmada
                    && Boolean.TRUE.equals(guardado().get("comprado"));
        });
        check("Play: dos pulsaciones seguidas abren un solo pago", () -> {
            nueva(10);
            abrir();
            premium.comprar();
            premium.comprar();
            Handler.pasar(100);
            premium.comprar();
            Handler.pasar(100);
            return BillingClient.pagosAbiertos == 1;
        });
        check("Play: comprar antes de que Google conteste abre el pago en cuanto contesta", () -> {
            nueva(10);
            Handler.vaciar();
            app = new android.app.Activity();
            premium = new Premium(app, j -> ultimo = j);
            premium.comprar();
            boolean antes = BillingClient.pagosAbiertos == 0 && avisado("ocupado").equals("comprar");
            Handler.pasar(100);
            return antes && BillingClient.pagosAbiertos == 1;
        });
        check("Play: cancelar no enseña ningún error y se puede volver a comprar", () -> {
            nueva(10);
            abrir();
            premium.comprar();
            Handler.pasar(100);
            BillingClient.avisar(BillingResponseCode.USER_CANCELED);
            Handler.pasar(100);
            boolean limpio = avisado("error").isEmpty() && avisado("ocupado").isEmpty() && !comprado();
            premium.comprar();
            Handler.pasar(100);
            return limpio && BillingClient.pagosAbiertos == 2;
        });
        check("Play: si se vuelve del pago sin respuesta, el botón no se queda bloqueado", () -> {
            nueva(10);
            abrir();
            premium.comprar();
            Handler.pasar(100);
            premium.repasar();
            Handler.pasar(100);
            premium.comprar();
            Handler.pasar(100);
            return BillingClient.pagosAbiertos == 2;
        });
        check("Play: sin conexión, comprar lo explica y al volver la conexión funciona", () -> {
            nueva(10);
            BillingClient.red = BillingResponseCode.NETWORK_ERROR;
            abrir();
            premium.comprar();
            Handler.pasar(100);
            boolean dicho = ver("error").contains("conectar con Google Play") && ver("ocupado").isEmpty();
            BillingClient.red = BillingResponseCode.OK;
            premium.comprar();
            Handler.pasar(100);
            return dicho && BillingClient.pagosAbiertos == 1 && ver("error").isEmpty();
        });
        check("Play: si Google no llega a contestar, a los 30 segundos lo dice", () -> {
            nueva(10);
            BillingClient.muda = true;
            abrir();
            premium.comprar();
            Handler.pasar(31_000);
            return !ver("error").isEmpty() && ver("ocupado").isEmpty();
        });
        check("Play: aparato sin cuenta de Google o sin cobros: dice qué mirar", () -> {
            nueva(10);
            BillingClient.red = BillingResponseCode.BILLING_UNAVAILABLE;
            abrir();
            premium.comprar();
            Handler.pasar(100);
            return ver("error").contains("no puede cobrar en este aparato");
        });
        check("Play: producto sin publicar o no vendido en el país: no echa la culpa a la conexión", () -> {
            nueva(10);
            BillingClient.precio = null;
            abrir();
            premium.comprar();
            Handler.pasar(100);
            return ver("error").contains("no ofrece Premium") && BillingClient.pagosAbiertos == 0;
        });
        check("Play: si el precio no llega, se vuelve a pedir solo", () -> {
            nueva(10);
            BillingClient.red = BillingResponseCode.SERVICE_UNAVAILABLE;
            abrir();
            BillingClient.red = BillingResponseCode.OK;
            Handler.pasar(6_000);
            return ver("precio").equals("4,99 €") && avisado("precio").equals("4,99 €");
        });
        check("Play: y si sigue sin llegar no se pide sin parar", () -> {
            nueva(10);
            BillingClient.red = BillingResponseCode.SERVICE_UNAVAILABLE;
            abrir();
            Handler.pasar(3_600_000);
            return BillingClient.preguntasPrecio > 1 && BillingClient.preguntasPrecio < 8;
        });
        check("Play: si Android cierra la conexión, al volver a la app se vuelven a mirar las compras", () -> {
            nueva(10);
            abrir();
            BillingClient.desconectar();
            BillingClient.cuenta.add(compra(PurchaseState.PURCHASED));
            premium.repasar();
            Handler.pasar(100);
            return comprado();
        });
        check("Play: «ya lo tienes» al comprar lo recupera", () -> {
            nueva(10);
            abrir();
            BillingClient.cuenta.add(compra(PurchaseState.PURCHASED));
            BillingClient.alAbrir = BillingResponseCode.ITEM_ALREADY_OWNED;
            premium.comprar();
            Handler.pasar(100);
            return comprado() && ver("ocupado").isEmpty() && ver("error").isEmpty();
        });
        check("Play: «ya lo tienes» pero la compra no sale: lo dice, sin dejarlo en silencio", () -> {
            nueva(10);
            abrir();
            BillingClient.alAbrir = BillingResponseCode.ITEM_ALREADY_OWNED;
            premium.comprar();
            Handler.pasar(100);
            return !comprado() && ver("error").contains("ya está comprado") && ver("ocupado").isEmpty();
        });
        check("Play: pago pendiente: no activa nada, no lo confirma y, al aprobarse, se activa", () -> {
            nueva(10);
            abrir();
            premium.comprar();
            Handler.pasar(100);
            Purchase c = compra(PurchaseState.PENDING);
            BillingClient.cuenta.add(c);
            BillingClient.avisar(BillingResponseCode.OK, c);
            Handler.pasar(100);
            boolean espera = ver("pendiente").equals("true") && !comprado() && BillingClient.confirmaciones == 0 && avisado("ocupado").isEmpty();
            c.estado = PurchaseState.PURCHASED;
            premium.repasar();
            Handler.pasar(100);
            return espera && comprado() && c.confirmada && ver("pendiente").equals("false");
        });
        check("Play: pago pendiente rechazado: deja de esperarlo", () -> {
            nueva(10);
            BillingClient.cuenta.add(compra(PurchaseState.PENDING));
            abrir();
            boolean espera = ver("pendiente").equals("true");
            BillingClient.cuenta.clear();
            premium.repasar();
            Handler.pasar(100);
            return espera && ver("pendiente").equals("false") && !comprado();
        });
        check("Play: si confirmar la compra falla, se repite hasta que vale", () -> {
            nueva(10);
            abrir();
            BillingClient.alConfirmar.add(BillingResponseCode.SERVICE_UNAVAILABLE);
            BillingClient.alConfirmar.add(BillingResponseCode.ERROR);
            pagar();
            Handler.pasar(10_000);
            return BillingClient.cuenta.get(0).confirmada && BillingClient.confirmaciones == 3 && comprado();
        });
        check("Play: y si falla siempre, se vuelve a probar al volver a la app, sin repetirlo sin parar", () -> {
            nueva(10);
            abrir();
            for (int i = 0; i < 5; i++) BillingClient.alConfirmar.add(BillingResponseCode.NETWORK_ERROR);
            pagar();
            Handler.pasar(3_600_000);
            int veces = BillingClient.confirmaciones;
            boolean sin = !BillingClient.cuenta.get(0).confirmada;
            premium.repasar();
            Handler.pasar(100);
            return veces == 5 && sin && BillingClient.cuenta.get(0).confirmada;
        });
        check("Play: una respuesta con error no quita Premium a quien pagó", () -> {
            nueva(10);
            guardado().put("comprado", true);
            BillingClient.red = BillingResponseCode.ERROR;
            abrir();
            return comprado();
        });
        check("Play: una respuesta vacía suelta tampoco lo quita", () -> {
            nueva(10);
            guardado().put("comprado", true);
            abrir();
            premium.repasar();
            Handler.pasar(100);
            return comprado();
        });
        check("Play: una pregunta hecha antes de pagar, que llega después, no quita lo que se acaba de pagar", () -> {
            nueva(10);
            abrir();
            premium.repasar();
            BillingClient.avisar(BillingResponseCode.OK, compra(PurchaseState.PURCHASED));
            Handler.pasar(100);
            return comprado();
        });
        check("Play: si Google lleva días diciendo que no hay compra (devolución u otra cuenta), se quita", () -> {
            nueva(10);
            guardado().put("comprado", true);
            abrir();
            guardado().put("vacio", System.currentTimeMillis() - 3 * DIA - 1000);
            premium.repasar();
            Handler.pasar(100);
            return !comprado() && avisado("comprado").equals("false");
        });
        check("Play: y si por medio vuelve a salir, la cuenta empieza de cero", () -> {
            nueva(10);
            guardado().put("comprado", true);
            guardado().put("vacio", System.currentTimeMillis() - 30 * DIA);
            BillingClient.cuenta.add(compra(PurchaseState.PURCHASED));
            abrir();
            BillingClient.cuenta.clear();
            premium.repasar();
            Handler.pasar(100);
            return comprado();
        });
        check("Play: en un aparato nuevo con la misma cuenta se recupera solo al abrir", () -> {
            nueva(0);
            Purchase c = compra(PurchaseState.PURCHASED);
            c.confirmada = true;
            BillingClient.cuenta.add(c);
            abrir();
            return comprado() && BillingClient.confirmaciones == 0;
        });
        check("Play: «Ya lo he comprado» lo recupera", () -> {
            nueva(10);
            abrir();
            BillingClient.cuenta.add(compra(PurchaseState.PURCHASED));
            restaurar();
            boolean mirando = avisado("ocupado").equals("restaurar");
            Handler.pasar(100);
            return mirando && comprado() && ver("ocupado").isEmpty();
        });
        check("Play: «Ya lo he comprado» sin compra dice que esa cuenta no la tiene", () -> {
            nueva(10);
            abrir();
            restaurar();
            Handler.pasar(100);
            return ver("aviso").contains("No hay ninguna compra") && ver("error").isEmpty() && ver("ocupado").isEmpty() && !comprado();
        });
        check("Play: «Ya lo he comprado» sin conexión dice que no ha podido mirarlo", () -> {
            nueva(10);
            abrir();
            BillingClient.red = BillingResponseCode.NETWORK_ERROR;
            restaurar();
            Handler.pasar(100);
            return ver("error").contains("conectar") && ver("aviso").isEmpty();
        });
        check("Play: «Ya lo he comprado» con el pago pendiente lo dice", () -> {
            nueva(10);
            BillingClient.cuenta.add(compra(PurchaseState.PENDING));
            abrir();
            restaurar();
            Handler.pasar(100);
            return ver("pendiente").equals("true") && ver("aviso").contains("sin confirmar");
        });
        check("Play: la compra de otro producto no activa Premium", () -> {
            nueva(10);
            BillingClient.cuenta.add(new Purchase("otra-cosa", PurchaseState.PURCHASED));
            abrir();
            return !comprado();
        });
        check("Play: con la app cerrada, lo que llegue tarde no hace nada", () -> {
            nueva(10);
            abrir();
            premium.comprar();
            premium.cerrar();
            ultimo = "nada";
            Handler.pasar(60_000);
            return ultimo.equals("nada") && BillingClient.pagosAbiertos == 0;
        });
        check("Play: los mensajes también están en inglés", () -> {
            Textos.poner("en");
            nueva(10);
            abrir();
            restaurar();
            Handler.pasar(100);
            String uno = ver("aviso");
            BillingClient.red = BillingResponseCode.BILLING_UNAVAILABLE;
            premium.comprar();
            Handler.pasar(100);
            String dos = ver("error");
            BillingClient.red = BillingResponseCode.NETWORK_ERROR;
            premium.comprar();
            Handler.pasar(100);
            String tres = ver("error");
            Textos.poner("es");
            return uno.startsWith("There’s no") && dos.startsWith("Google Play can’t") && tres.startsWith("Couldn’t connect");
        });
        fin();
    }
}
