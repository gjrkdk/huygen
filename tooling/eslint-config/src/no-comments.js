const directives = [
  /^\s*eslint(-disable|-enable|-disable-line|-disable-next-line|-env)?(\s|$)/,
  /^\s*(global|globals|exported)\s/,
  /^\s*@ts-(expect-error|ignore|nocheck|check)(\s|$)/,
  /^\/\s*<reference\s/,
];

function isDirective(comment) {
  return directives.some((directive) => directive.test(comment.value));
}

export const noComments = {
  meta: {
    type: "suggestion",
    docs: { description: "Disallow comments other than compiler and linter directives" },
    schema: [],
    messages: {
      comment: "No comments in code: let names and structure explain it. Only compiler and linter directives are allowed.",
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!isDirective(comment)) {
            context.report({ loc: comment.loc, messageId: "comment" });
          }
        }
      },
    };
  },
};
