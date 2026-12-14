import { capabilities } from "@/platform/capabilities";
import { View } from "react-native";
import AudioDeviceSettings from "@/components/Settings/AudioDeviceSettings";
import CrossfadeSettings from "@/components/Settings/CrossfadeSettings";
import LoudnessNormalizationSettings from "@/components/Settings/LoudnessNormalizationSettings";

export default function AudioSection() {
    return (
        <View>
            <LoudnessNormalizationSettings />
            {capabilities.transitions && <CrossfadeSettings />}
            <AudioDeviceSettings />
        </View>
    );
}
