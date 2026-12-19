const original = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith("https://api.stripe.com")) return original(url.replace("https://api.stripe.com", "http://localhost:4010"), init);
  return original(input, init);
};
