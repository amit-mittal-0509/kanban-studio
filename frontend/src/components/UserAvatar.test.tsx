import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { UserAvatar } from "@/components/UserAvatar";

describe("UserAvatar", () => {
  it("shows the photo without sending a referrer", () => {
    const { container } = render(<UserAvatar name="Ada Lovelace" avatarUrl="https://lh3.googleusercontent.com/a/ada" />);
    const image = container.querySelector("img");
    expect(image).toHaveAttribute("src", "https://lh3.googleusercontent.com/a/ada");
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it("falls back to the initial when there is no photo or it fails to load", () => {
    const { container, rerender } = render(<UserAvatar name="user" avatarUrl={null} />);
    expect(container).toHaveTextContent("u");
    expect(container.querySelector("img")).toBeNull();

    rerender(<UserAvatar name="Ada Lovelace" avatarUrl="https://example.com/broken.png" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("A");
  });
});
