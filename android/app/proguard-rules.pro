# Keep UniFFI / JNA runtime bindings intact under R8 release shrinking
-keep class com.sun.jna.** { *; }
-keepclassmembers class * extends com.sun.jna.** { *; }
-keep class uniffi.compactor_mobile.** { *; }
-keepclassmembers class uniffi.compactor_mobile.** { *; }
-dontwarn java.awt.**
