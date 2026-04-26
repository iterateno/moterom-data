import { defineConfig } from "eslint/config";
import js from "@eslint/js";
import jsdoc from "eslint-plugin-jsdoc";
import prettier from "eslint-plugin-prettier/recommended";
import globals from "globals";

export default defineConfig(
  [
    {
      files: ["src/**/*.js"],
      plugins: {
        js,
      },
      extends: ["js/recommended"],
      languageOptions: {
        ecmaVersion: 2025,
        globals: {
          ...globals.nodeBuiltin,
        },
      },
      rules: {
        "no-unused-vars": "warn",
        "no-undef": "warn",
      },
    },
    jsdoc.configs["flat/recommended-typescript-flavor"],
    {
      files: ["src/**/*.js"],
      plugins: {
        jsdoc,
      },
      rules: {
        "jsdoc/check-tag-names": "error",
      },
    },
  ],
  prettier,
);
