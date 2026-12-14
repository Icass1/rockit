// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Dialog } from "../../../apps/web/components/ui/Dialog";

// jsdom has no layout, so give every dialog a fixed box at (100,100)-(300,300).
beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
        this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
        this.open = false;
    };
    vi.spyOn(
        HTMLDialogElement.prototype,
        "getBoundingClientRect"
    ).mockReturnValue(new DOMRect(100, 100, 200, 200));
});
afterEach(cleanup);

function renderDialog(): { onClose: () => void; dialog: HTMLElement } {
    const onClose = vi.fn();
    render(
        <Dialog open onClose={onClose} titleId="fixture-title">
            <h2 id="fixture-title">Fixture</h2>
            <p>Body text</p>
        </Dialog>
    );
    return { onClose, dialog: screen.getByRole("dialog", { hidden: true }) };
}

it("closes when the press starts on the backdrop", () => {
    const { onClose, dialog } = renderDialog();
    fireEvent.pointerDown(dialog, { clientX: 10, clientY: 10 });
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
    expect(onClose).toHaveBeenCalledOnce();
});

it("stays open when the press starts inside and is released on the backdrop", () => {
    const { onClose, dialog } = renderDialog();
    fireEvent.pointerDown(screen.getByText("Body text"), {
        clientX: 150,
        clientY: 150,
    });
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
    expect(onClose).not.toHaveBeenCalled();
});

it("stays open when the press lands on the dialog's own padding", () => {
    const { onClose, dialog } = renderDialog();
    fireEvent.pointerDown(dialog, { clientX: 105, clientY: 105 });
    fireEvent.click(dialog, { clientX: 105, clientY: 105 });
    expect(onClose).not.toHaveBeenCalled();
});
