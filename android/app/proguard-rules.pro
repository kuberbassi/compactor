# Keep UniFFI / JNA runtime bindings intact under R8 release shrinking
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class * extends com.sun.jna.Structure { *; }
-keep class * extends com.sun.jna.PointerType { *; }
-keep class * extends com.sun.jna.Union { *; }
-keep class * extends com.sun.jna.Callback { *; }
-keepclassmembers class * extends com.sun.jna.Structure {
    public <fields>;
    public java.util.List getFieldOrder();
}
-keep class uniffi.compactor_mobile.** { *; }
-keep class uniffi.** { *; }
-keepclassmembers class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-dontwarn java.awt.**
-dontwarn java.lang.ref.Cleaner
-dontwarn org.slf4j.**
