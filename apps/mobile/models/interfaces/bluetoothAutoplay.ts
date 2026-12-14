export interface BluetoothDevice {
    address: string;
    name: string;
}

export interface BluetoothAutoplayPreferences {
    enabled: boolean;
    selectedOnly: boolean;
    openOnConnect: boolean;
    selectedDevices: string[];
}

export interface BluetoothAutoplaySettings extends BluetoothAutoplayPreferences {
    devices: BluetoothDevice[];
    permissionGranted: boolean;
    canOpenAutomatically: boolean;
    canStartInBackground: boolean;
}

export interface BluetoothAutoplayNativeModule {
    getBluetoothSettings(): Promise<BluetoothAutoplaySettings>;
    setBluetoothSettings(
        enabled: boolean,
        selectedOnly: boolean,
        openOnConnect: boolean,
        devices: string[]
    ): Promise<void>;
    consumeBluetoothAutoplay(): Promise<"waiting" | "play" | null>;
    clearBluetoothAutoplay(): void;
    openBluetoothLaunchSettings(): Promise<void>;
    openBluetoothBackgroundSettings(): Promise<void>;
}
