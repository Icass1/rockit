import { BaseHttp, type IApiFetchOptions } from "@rockit/shared";

/** The shared HTTP client, sent through the lab's ``/backend`` proxy. */
export class LabHttp extends BaseHttp {
    protected static override async baseApiFetchAsync(
        path: string,
        options: IApiFetchOptions = {}
    ): Promise<Response> {
        const { method = "GET", headers, body, signal } = options;
        return fetch(`/backend${path}`, {
            method,
            headers,
            body,
            credentials: "same-origin",
            signal,
        });
    }
}
