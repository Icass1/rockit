import { useWindowDimensions } from "react-native";

// A portrait phone with its software keyboard open can also be wider than tall.
export function useLandscape() {
    const { width, height } = useWindowDimensions();
    return width >= 500 && width > height;
}
