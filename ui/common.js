// Shared bits for NetBan's own pages.
async function netbanApplyFont() {
  const s = await NetBanStore.get();
  document.documentElement.classList.toggle("newfont", !!s.settings.newFont);
  return s;
}
function netbanReasonLabel(r) { return r === "paywall" ? "paywall" : "bad behaviour"; }
