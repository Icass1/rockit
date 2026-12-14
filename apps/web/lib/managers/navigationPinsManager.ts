import { NavigationPinsManager as SharedManager } from "@/managers/navigationPinsManager";
import type { NavigationPinsServices } from "@/models/interfaces/navigationPinsServices";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";

export class NavigationPinsManager extends SharedManager {
    constructor(dependencies?: NavigationPinsServices) {
        super(() => ({
            ...(dependencies ?? rockIt),
            http: Http,
        }));
    }
    override start(): void {
        if (typeof window !== "undefined") super.start();
    }
}
