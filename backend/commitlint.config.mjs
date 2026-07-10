export default {
  rules: {
    // Use the custom plugin rule
    "type-pattern/type-pattern": [2, "always"],
  },
  plugins: [
    {
      rules: {
        /**
         * Custom rule to match the required commit message pattern:
         *   /^(feat|fix|chore|docs|refactor|test|perf)(:\s|[\(\/])/
         *
         * Allowed examples:
         *   feat: add auth
         *   [feat]: login
         *   fix: token expiry
         *   chore(deps): update
         */
        "type-pattern/type-pattern": (parsed) => {
          const { raw } = parsed;
          const pattern =
            /^(feat|fix|chore|docs|refactor|test|perf)(:\s|[\(\[\/])/;

          if (!pattern.test(raw)) {
            return [
              false,
              `Commit message must match pattern: type: message or [type]: message\n` +
                `Allowed types: feat, fix, chore, docs, refactor, test, perf\n` +
                `Examples: "feat: add auth", "[feat]: login", "fix: token expiry"`,
            ];
          }

          return [true, ""];
        },
      },
    },
  ],
};
