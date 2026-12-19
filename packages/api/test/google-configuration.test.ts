import { describe, expect, it } from "vitest";
import { googleSignInFrom } from "../src/google-configuration";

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
