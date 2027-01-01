package android.content.pm;

public class PackageManager {
    public long instalada;

    public PackageInfo getPackageInfo(String nombre, int opciones) {
        PackageInfo i = new PackageInfo();
        i.firstInstallTime = instalada;
        return i;
    }
}
