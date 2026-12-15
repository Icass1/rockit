export interface AdminApk {
    name: string;
    size: number;
    readBase64Chunk(start: number, end: number): Promise<string>;
}
