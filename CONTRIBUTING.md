# Contributing

Run ./run.sh once to install the project dependencies. Use a separate test instance without credentials or real alerts. For frontend development run npm run dev from frontend while the backend runs on port 8000.

Before opening a pull request run these checks from the repository root.

```sh
.venv/bin/python -m unittest backend.test_main
npm --prefix frontend run build
node frontend/test.mjs
```

The browser suite needs the app running on port 8000 (or set SENTINEL_URL) and local Chrome. It fakes API responses in the browser, so it never changes real settings, history or alerts. Add `flow`, `sizes` or `modes` to run one part. CI uses Playwright Chromium and the Docker build.

Describe the change and include desktop and mobile screenshots for visible changes. Remove any private tenant or network information.
