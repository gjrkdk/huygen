import { describe, expect, it } from "vitest";
import { gitHubSignInFrom, googleSignInFrom, microsoftSignInFrom } from "../src/sign-in-provider-configuration";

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
