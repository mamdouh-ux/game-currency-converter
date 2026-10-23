// Runs in the Steam page's own context (injected as a web-accessible script) and answers
// requests for a small, fixed set of page variables used to detect the store country.
(function () {
  const FROM_PAGE = "steamcc-from-page";
  const TO_PAGE = "steamcc-to-page";
  const ALLOWED_KEYS = new Set([
    "UserConfig.country_code",
    "UserConfig.logged_in",
    "SSR.loaderData.0.storeBrowseContext.country",
  ]);

  const get = (obj, path) => path.split(".").reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);

  window.addEventListener(TO_PAGE, (event) => {
    let message;
    try {
      message = JSON.parse(event.detail);
    } catch (_) {
      return;
    }
    const { type, data } = message || {};
    if (type !== `${TO_PAGE}:get-page-var` || !ALLOWED_KEYS.has(data?.key)) return;
    let value;
    try {
      value = get(window, data.key);
    } catch (_) {
      value = undefined;
    }
    window.postMessage(
      {
        type: `${FROM_PAGE}:get-page-var`,
        data: { resourceId: data.resourceId, payload: JSON.stringify(value ?? null) },
      },
      window.location.origin
    );
  });

  window.postMessage({ type: `${FROM_PAGE}:script-loaded` }, window.location.origin);
})();
