import { render } from "vitest-browser-react";
import { CompanyAvatar } from "../companies/CompanyAvatar";
import { Avatar } from "../contacts/Avatar";
import { localImageSrc } from "../misc/localImageSrc";
import type { Company } from "../types";
import { buildCompany, buildContact, StoryWrapper } from "@/test/StoryWrapper";

// Records every URL the page tries to reach by the usual browser channels:
// fetch, XMLHttpRequest, beacons, and images (including `new Image()` preloads).
const recordRequests = () => {
  const urls: string[] = [];
  const track = (input: unknown) => {
    const raw =
      input instanceof Request ? input.url : String(input ?? "").toString();
    if (raw) urls.push(new URL(raw, window.location.href).href);
  };
  const realFetch = window.fetch;
  const realOpen = XMLHttpRequest.prototype.open;
  const realBeacon = navigator.sendBeacon;
  const srcDescriptor = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "src",
  )!;

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    track(input);
    return realFetch(input, init);
  }) as typeof fetch;
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: [boolean?, string?, string?]
  ) {
    track(url);
    return realOpen.call(this, method, url, ...(rest as [boolean]));
  } as typeof XMLHttpRequest.prototype.open;
  navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
    track(url);
    return realBeacon.call(navigator, url, data);
  };
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    ...srcDescriptor,
    set(value: string) {
      track(value);
      srcDescriptor.set!.call(this, value);
    },
  });

  return {
    urls,
    restore: () => {
      window.fetch = realFetch;
      XMLHttpRequest.prototype.open = realOpen;
      navigator.sendBeacon = realBeacon;
      Object.defineProperty(HTMLImageElement.prototype, "src", srcDescriptor);
    },
  };
};

const foreignHosts = (urls: string[]) =>
  urls
    .map((url) => new URL(url))
    .filter(
      (url) =>
        !["data:", "blob:"].includes(url.protocol) &&
        url.origin !== window.location.origin,
    )
    .map((url) => url.host);

describe("CRM egress", () => {
  let recorder: ReturnType<typeof recordRequests> | undefined;

  afterEach(() => {
    recorder?.restore();
    recorder = undefined;
    vi.unstubAllEnvs();
  });

  // StoryWrapper mounts the real <CRM> (and so <Admin>) with a FakeRest data
  // provider and a local auth provider, so anything CRM or Admin fire at mount
  // time is recorded, not only what the avatar components do.
  it("issues no request to a host other than the origin when rendering the CRM", async () => {
    // Arrange
    vi.stubEnv("NODE_ENV", "production");
    recorder = recordRequests();
    const contact = buildContact({
      avatar: { src: "https://www.gravatar.com/avatar/abc?d=404" },
    });
    const company = buildCompany({
      logo: {
        src: "https://favicon.show/example.com",
        title: "logo",
      } as Company["logo"],
    });

    // Act
    const screen = await render(
      <StoryWrapper data={{ contacts: [contact], companies: [company] }}>
        <Avatar record={contact} />
        <CompanyAvatar record={company} />
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("AL")).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Assert
    expect(foreignHosts(recorder.urls)).toEqual([]);
  });

  it("shows initials when the stored avatar or logo points to another host", async () => {
    // Arrange
    const contact = buildContact({
      avatar: { src: "https://www.gravatar.com/avatar/abc?d=404" },
    });
    const company = buildCompany({
      logo: {
        src: "https://favicon.show/example.com",
        title: "logo",
      } as Company["logo"],
    });

    // Act
    const screen = await render(
      <StoryWrapper data={{ contacts: [contact], companies: [company] }}>
        <Avatar record={contact} />
        <CompanyAvatar record={company} />
      </StoryWrapper>,
    );

    // Assert
    await expect.element(screen.getByText("AL")).toBeVisible();
    await expect.element(screen.getByText("A", { exact: true })).toBeVisible();
    expect(screen.container.querySelector("img")).toBeNull();
  });
});

describe("localImageSrc", () => {
  it.each([
    ["data:image/png;base64,AAAA", "data:image/png;base64,AAAA"],
    ["blob:http://localhost/1", "blob:http://localhost/1"],
    ["/logos/acme.png", "/logos/acme.png"],
    ["https://www.gravatar.com/avatar/abc", undefined],
    ["//favicon.show/example.com", undefined],
    ["", undefined],
    [undefined, undefined],
  ])("maps %s to %s", (input, expected) => {
    expect(localImageSrc(input)).toBe(expected);
  });
});
