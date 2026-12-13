import { BaseSearchResultsItemSchema } from "@/dto";
import { groupSearchResults } from "@/utils/searchResultGroups";
import { expect, it } from "vitest";

function album(provider: string, id: string, artist?: string) {
    return BaseSearchResultsItemSchema.parse({
        type: "album",
        name: "Supercycle (Live)",
        provider,
        providerUrl: `https://example.com/${id}`,
        imageUrl: "",
        artists: artist ? [{ name: artist, url: "" }] : [],
        downloaded: false,
        url: null,
    });
}

it("joins an uncredited album with its unambiguous counterpart and keeps both sources", () => {
    const local = {
        ...album("Source A", "local"),
        publicId: "album-1",
        downloaded: true,
    };
    const other = album("Source B", "remote", "twenty one pilots");

    const groups = groupSearchResults([local, other]);
    expect(groups).toHaveLength(1);
    expect(groups[0].media).toMatchObject({
        publicId: "album-1",
        artists: other.artists,
    });
    expect(groups[0].sources.map((source) => source.providerUrl)).toEqual([
        local.providerUrl,
        other.providerUrl,
    ]);
});

it("keeps editions separate when credits or releases make a title ambiguous", () => {
    const missing = album("Source A", "missing");
    const first = album("Source B", "first", "First artist");
    const second = album("Source C", "second", "Another artist");
    expect(groupSearchResults([missing, first, second])).toHaveLength(3);
    expect(
        groupSearchResults([
            missing,
            first,
            { ...first, providerUrl: second.providerUrl },
        ])
    ).toHaveLength(3);
});
