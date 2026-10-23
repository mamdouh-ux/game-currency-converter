// Counts DOM mutations on a settled page over `ms`. A correct page script makes none.
module.exports = async function countIdleMutations(page, ms = 2000) {
  return page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        let n = 0;
        const o = new MutationObserver((list) => (n += list.length));
        o.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
        setTimeout(() => {
          o.disconnect();
          resolve(n);
        }, ms);
      }),
    ms
  );
};
