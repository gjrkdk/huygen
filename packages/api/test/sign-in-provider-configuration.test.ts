import { describe, expect, it } from "vitest";
import { gitHubAppSlugFrom, gitHubSignInFrom, googleSignInFrom, linearConnectionFrom, microsoftSignInFrom } from "../src/sign-in-provider-configuration";

const address = { BETTER_AUTH_URL: "https://huygen.example" };

describe("googleSignInFrom", () => {
  it("leaves Google off without its keys", () => {
    expect(googleSignInFrom({})).toBeNull();
    expect(googleSignInFrom({ ...address, GOOGLE_CLIENT_ID: " ", GOOGLE_CLIENT_SECRET: "" })).toBeNull();
  });

  it("turns Google on with both keys", () => {
    expect(googleSignInFrom({ ...address, GOOGLE_CLIENT_ID: " client.apps.googleusercontent.com ", GOOGLE_CLIENT_SECRET: "secret" })).toEqual({
      clientId: "client.apps.googleusercontent.com",
      clientSecret: "secret",
    });
  });

  it("refuses only one of the two keys", () => {
    expect(() => googleSignInFrom({ ...address, GOOGLE_CLIENT_ID: "client" })).toThrow(
      "Signing in with Google needs both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; set GOOGLE_CLIENT_SECRET, or leave out GOOGLE_CLIENT_ID to run without Google.",
    );
    expect(() => googleSignInFrom({ ...address, GOOGLE_CLIENT_SECRET: "secret" })).toThrow(
      "Signing in with Google needs both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; set GOOGLE_CLIENT_ID, or leave out GOOGLE_CLIENT_SECRET to run without Google.",
    );
  });

  it("refuses the keys without the address of the server that Google sends people back to", () => {
    expect(() => googleSignInFrom({ GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" })).toThrow(
      "Signing in with Google needs BETTER_AUTH_URL, the address of this server, because Google sends people back to it.",
    );
  });
});

describe("microsoftSignInFrom", () => {
  it("leaves Microsoft off without its keys", () => {
    expect(microsoftSignInFrom({ ...address, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" })).toBeNull();
  });

  it("turns Microsoft on with both keys", () => {
    expect(microsoftSignInFrom({ ...address, MICROSOFT_CLIENT_ID: " 00000000-0000-4000-8000-000000000000 ", MICROSOFT_CLIENT_SECRET: "secret" })).toEqual({
      clientId: "00000000-0000-4000-8000-000000000000",
      clientSecret: "secret",
    });
  });

  it("refuses only one of the two keys, and the keys without the address of the server", () => {
    expect(() => microsoftSignInFrom({ ...address, MICROSOFT_CLIENT_SECRET: "secret" })).toThrow(
      "Signing in with Microsoft needs both MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET; set MICROSOFT_CLIENT_ID, or leave out MICROSOFT_CLIENT_SECRET to run without Microsoft.",
    );
    expect(() => microsoftSignInFrom({ MICROSOFT_CLIENT_ID: "client", MICROSOFT_CLIENT_SECRET: "secret" })).toThrow(
      "Signing in with Microsoft needs BETTER_AUTH_URL, the address of this server, because Microsoft sends people back to it.",
    );
  });
});

describe("gitHubSignInFrom", () => {
  it("leaves GitHub off without its keys", () => {
    expect(gitHubSignInFrom({ ...address, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" })).toBeNull();
  });

  it("turns GitHub on with the client id and secret of the GitHub App", () => {
    expect(gitHubSignInFrom({ ...address, GITHUB_CLIENT_ID: " Iv23liExample ", GITHUB_CLIENT_SECRET: "secret" })).toEqual({
      clientId: "Iv23liExample",
      clientSecret: "secret",
    });
  });

  it("refuses only one of the two keys, and the keys without the address of the server", () => {
    expect(() => gitHubSignInFrom({ ...address, GITHUB_CLIENT_ID: "Iv23liExample" })).toThrow(
      "Signing in with GitHub needs both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET; set GITHUB_CLIENT_SECRET, or leave out GITHUB_CLIENT_ID to run without GitHub.",
    );
    expect(() => gitHubSignInFrom({ GITHUB_CLIENT_ID: "Iv23liExample", GITHUB_CLIENT_SECRET: "secret" })).toThrow(
      "Signing in with GitHub needs BETTER_AUTH_URL, the address of this server, because GitHub sends people back to it.",
    );
  });
});

describe("linearConnectionFrom", () => {
  it("leaves Linear off without its keys, and turns it on with both", () => {
    expect(linearConnectionFrom({ ...address, GITHUB_CLIENT_ID: "client", GITHUB_CLIENT_SECRET: "secret" })).toBeNull();
    expect(linearConnectionFrom({ ...address, LINEAR_CLIENT_ID: " client ", LINEAR_CLIENT_SECRET: "secret" })).toEqual({ clientId: "client", clientSecret: "secret" });
  });

  it("refuses only one of the two keys, and the keys without the address of the server", () => {
    expect(() => linearConnectionFrom({ ...address, LINEAR_CLIENT_ID: "client" })).toThrow(
      "Connecting Linear for suggestions needs both LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET; set LINEAR_CLIENT_SECRET, or leave out LINEAR_CLIENT_ID to run without Linear.",
    );
    expect(() => linearConnectionFrom({ LINEAR_CLIENT_ID: "client", LINEAR_CLIENT_SECRET: "secret" })).toThrow(
      "Connecting Linear for suggestions needs BETTER_AUTH_URL, the address of this server, because Linear sends people back to it.",
    );
  });
});

describe("gitHubAppSlugFrom", () => {
  const keys = { ...address, GITHUB_CLIENT_ID: "Iv23liExample", GITHUB_CLIENT_SECRET: "secret" };

  it("leaves the connection for suggestions off without GITHUB_APP_SLUG", () => {
    expect(gitHubAppSlugFrom({ ...keys, GITHUB_APP_SLUG: " " })).toBeNull();
  });

  it("gives the slug of the GitHub App next to its keys", () => {
    expect(gitHubAppSlugFrom({ ...keys, GITHUB_APP_SLUG: " huygen-example " })).toBe("huygen-example");
  });

  it("refuses an address instead of a slug, and a slug without the keys", () => {
    expect(() => gitHubAppSlugFrom({ ...keys, GITHUB_APP_SLUG: "https://github.com/apps/huygen" })).toThrow(
      "set it to the last part of the address of your GitHub App, https://github.com/apps/<slug>.",
    );
    expect(() => gitHubAppSlugFrom({ ...address, GITHUB_APP_SLUG: "huygen-example" })).toThrow(
      "Connecting GitHub for suggestions needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET next to GITHUB_APP_SLUG",
    );
  });
});
