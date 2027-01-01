package org.json;

import java.util.LinkedHashMap;
import java.util.Map;

public class JSONObject {
    private final Map<String, Object> datos = new LinkedHashMap<>();

    public JSONObject put(String k, Object v) throws JSONException {
        datos.put(k, v);
        return this;
    }

    public JSONObject put(String k, boolean v) throws JSONException {
        return put(k, (Object) v);
    }

    public JSONObject put(String k, long v) throws JSONException {
        return put(k, (Object) v);
    }

    /** «clave=valor» por líneas: la prueba no necesita más. */
    @Override
    public String toString() {
        StringBuilder s = new StringBuilder("\n");
        for (Map.Entry<String, Object> e : datos.entrySet()) s.append(e.getKey()).append('=').append(e.getValue()).append('\n');
        return s.toString();
    }
}
