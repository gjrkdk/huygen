import { languages, type Language } from "@huygen/domain";

const fallbackLanguage: Language = "en";

function isLanguage(value: string): value is Language {
  return (languages as readonly string[]).includes(value);
}

function askedLanguages(acceptLanguage: string) {
  return acceptLanguage.split(",").map((part, order) => {
    const [tag = "", ...parameters] = part.split(";").map((piece) => piece.trim());
    const quality = parameters.find((parameter) => parameter.startsWith("q="));
    return { language: tag.toLowerCase().split("-")[0] ?? "", weight: quality ? Number(quality.slice(2)) : 1, order };
  });
}

export function browserLanguageOf(acceptLanguage: string | undefined): Language {
  const [preferred] = askedLanguages(acceptLanguage ?? "")
    .filter(({ language, weight }) => isLanguage(language) && weight > 0)
    .sort((one, other) => other.weight - one.weight || one.order - other.order);
  return (preferred?.language as Language | undefined) ?? fallbackLanguage;
}
