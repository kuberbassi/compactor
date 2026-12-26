# Keep UniFFI / JNA runtime bindings intact under R8 release shrinking
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep class com.sun.jna.** { *; }
-keepclassmembers class * extends com.sun.jna.** { *; }
-keep class * extends com.sun.jna.Structure { *; }
-keepclassmembers class * extends com.sun.jna.Structure {
    public <fields>;
    protected java.util.List getFieldOrder();
}
-keep class uniffi.compactor_mobile.** { *; }
-keepclassmembers class uniffi.compactor_mobile.** { *; }
-dontwarn java.awt.**
