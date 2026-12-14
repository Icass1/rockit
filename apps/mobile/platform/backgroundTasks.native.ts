import { AppRegistry, Platform } from "react-native";
import {
    BLUETOOTH_AUTOPLAY_TASK,
    runBluetoothAutoplay,
} from "@/lib/rockit/bluetoothAutoplayTask";

// Headless tasks must be registered before the native side starts them, so
// this runs from the entry file rather than from a screen.
if (Platform.OS === "android") {
    AppRegistry.registerHeadlessTask(
        BLUETOOTH_AUTOPLAY_TASK,
        () => runBluetoothAutoplay
    );
}
