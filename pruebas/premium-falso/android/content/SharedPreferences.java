package android.content;

import java.util.HashMap;
import java.util.Map;

public class SharedPreferences {
    public final Map<String, Object> datos = new HashMap<>();

    public boolean getBoolean(String k, boolean d) {
        return datos.containsKey(k) ? (Boolean) datos.get(k) : d;
    }

    public long getLong(String k, long d) {
        return datos.containsKey(k) ? (Long) datos.get(k) : d;
    }

    public Editor edit() {
        return new Editor();
    }

    public class Editor {
        private final Map<String, Object> cambios = new HashMap<>();

        public Editor putBoolean(String k, boolean v) {
            cambios.put(k, v);
            return this;
        }

        public Editor putLong(String k, long v) {
            cambios.put(k, v);
            return this;
        }

        public Editor remove(String k) {
            cambios.put(k, null);
            return this;
        }

        public void apply() {
            for (Map.Entry<String, Object> e : cambios.entrySet()) {
                if (e.getValue() == null) datos.remove(e.getKey());
                else datos.put(e.getKey(), e.getValue());
            }
        }
    }
}
