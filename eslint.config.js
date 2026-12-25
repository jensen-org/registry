import tseslint from "typescript-eslint";

const swallow = "CatchClause:not(:has(ThrowStatement)):not(:has(CallExpression[callee.property.name='push'])):not(:has(CallExpression[callee.name='fail'])):not(:has(CallExpression[callee.object.name='process'][callee.property.name='exit']))";

export default [
  { ignores: ["node_modules/**", "dist/**"] },
  {
    files: ["**/*.ts", "**/*.js"],
    languageOptions: { parser: tseslint.parser, ecmaVersion: "latest", sourceType: "module" },
    rules: {
      "no-empty": ["error", { allowEmptyCatch: false }],
      "no-unsafe-finally": "error",
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.object.name='Promise'][callee.property.name='allSettled']", message: "allSettled hides a rejection, use Promise.all" },
        { selector: "CallExpression[callee.property.name='catch']", message: "a promise catch swallows the error, let it reject" },
        { selector: swallow, message: "a catch must rethrow or record the problem" },
        { selector: "AssignmentExpression[left.object.name='process'][left.property.name='exitCode']", message: "exit non zero with process.exit or throw" },
        { selector: "LogicalExpression[operator='||'][right.type='Literal']", message: "a default hides missing data, fail with the reason" },
        { selector: "LogicalExpression:has(MemberExpression[object.object.name='process'][object.property.name='env'])", message: "an environment default hides a missing setting" },
      ],
    },
  },
];
