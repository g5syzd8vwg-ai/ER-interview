import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { PDFDocument } from "pdf-lib";

// Dashboard navigation and Vault startup regression coverage.
const browserName = process.env.PW_BROWSER || "chromium";
const browserType = browserName === "webkit" ? webkit : chromium;
const baseUrl = process.env.UNIFIED_PWA_BASE_URL || "http://127.0.0.1:4173/unified.html";
const expectedStartUrl = process.env.UNIFIED_PWA_EXPECTED_START_URL || "./unified.html";
const artifactDir = `artifacts/${browserName}`;
await fs.mkdir(artifactDir, { recursive: true });
const browser = await browserType.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on("pageerror", error => pageErrors.push(error.message));
page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });

async function visible(selector) {
  await page.locator(selector).waitFor({ state: "visible", timeout: 15000 });
}
async function waitSaved() {
  await page.waitForFunction(() => {
    const status = document.querySelector("#save-status")?.textContent || "";
    return status.startsWith("Saved ");
  }, { timeout: 10000 });
}
async function createAndEdit({ moduleId, profileId, rank, fieldPath }) {
  await page.locator('.sidebar-link[data-nav="new-interview"]').click();
  await page.locator(`.module-button[data-module="${moduleId}"]`).click();
  await visible("#selection-panel");
  await page.locator("#profile-select").selectOption(profileId);
  if (moduleId === "MST" && rank) {
    await page.locator("#rank-select").selectOption(rank);
    const purpose = await page.locator("#purpose-select").inputValue();
    assert.equal(purpose, rank === "Master" ? "Newcomer" : "Promotion");
  }
  await page.locator("#create-interview").click();
  await visible("#editor-view");
  const name = `Synthetic ${moduleId}${rank ? " " + rank : ""}`;
  await page.locator('[data-path="candidate.name"]').fill(name);
  if (fieldPath) await page.locator(`[data-path="${fieldPath}"]`).fill(`Synthetic field check — ${moduleId}`);
  const comment = page.locator('textarea[data-path$=".comment"], textarea[data-path$="comment"]');
  if (await comment.count()) await comment.first().fill(`Synthetic comment — ${moduleId}`);
  const grade = page.locator('select[data-path$=".evaluation"], select[data-path$=".grade"]');
  if (await grade.count()) await grade.first().selectOption("Good");
  await waitSaved();

  if (moduleId === "CE") {
    const priorQuestion = await page.locator(".question-card").first().locator(".question-text").textContent();
    await page.locator('[data-question-random="1"]').click();
    await page.waitForFunction(() => {
      const field = document.querySelector('textarea[data-path="questions[0].comment"]');
      const gradeField = document.querySelector('select[data-path="questions[0].evaluation"]');
      return field?.value === "" && gradeField?.value === "";
    }, { timeout: 10000 });
    const newQuestion = await page.locator(".question-card").first().locator(".question-text").textContent();
    assert.notEqual(newQuestion, priorQuestion, "CE random replacement should select a different question.");
  }

  let completedVessel = "";
  if (moduleId === "CE") {
    await page.locator("#complete-interview").click();
    await page.waitForFunction(() => document.querySelector("#editor-status")?.textContent === "Completed");
    assert.equal(await page.locator("#editor-readonly-note").isVisible(), false);
    assert.equal(await page.locator("#save-draft").textContent(), "Save Changes");
    assert.equal(await page.locator("#complete-interview").isVisible(), false);
    completedVessel = "Synthetic vessel updated after completion";
    await page.locator('[data-path="candidate.vessel"]').fill(completedVessel);
    await waitSaved();
  }

  await page.locator("#editor-back").click();
  await visible("#dashboard-layout");
  await page.locator('.sidebar-link[data-nav="register"]').click();
  await visible("#register-list");
  const row = page.locator("#register-list .register-row").filter({ hasText: name });
  await row.waitFor({ state: "visible", timeout: 15000 });
  await row.locator('[data-open-record]').click();
  await visible("#editor-view");
  assert.equal(await page.locator('[data-path="candidate.name"]').inputValue(), name);
  if (fieldPath) {
    assert.equal(
      await page.locator(`[data-path="${fieldPath}"]`).inputValue(),
      `Synthetic field check — ${moduleId}`
    );
  }
  if (completedVessel) {
    assert.equal(await page.locator('[data-path="candidate.vessel"]').inputValue(), completedVessel);
    assert.equal(await page.locator("#editor-status").textContent(), "Completed");
  }

  const reportTargets = {
    CE: { pages: 3, footer: "Form 001 CE - Rev.2 / Dec.2026" },
    EOW: { pages: 2, footer: "Form 001 EOW – Rev.2 / 12-2026" },
    OOW: { pages: 3, footer: "Form 001 OOW _ Rev.1 / 09-2026" }
  };
  const mstAssets = await page.evaluate(async () => Promise.all([1, 2, 3].map(async pageNo => {
    const url = new URL(`./assets/form-${pageNo}.jpg`, location.href);
    const response = await fetch(url, { cache: "no-store" });
    const blob = await response.blob();
    let decoded = null;
    let decodeError = "";
    try {
      const bitmap = await createImageBitmap(blob);
      decoded = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
    } catch (error) {
      decodeError = error?.message || String(error);
    }
    return {
      pageNo,
      url: url.href,
      status: response.status,
      contentType: response.headers.get("content-type"),
      byteLength: blob.size,
      decoded,
      decodeError
    };
  })));
  assert.ok(mstAssets.every(item => item.status === 200 && item.decoded?.width > 0 && item.decoded?.height > 0),
    "Original MST Form 001 page assets failed browser fetch/decode: " + JSON.stringify(mstAssets));
  if (moduleId === "MST") {
    // First isolate the Form 001 page-image renderer from the optional
    // handwritten signature conversion path.
    await page.locator('[data-path="interviewer.name"]').fill("Synthetic Browser Interviewer");
    await waitSaved();
    await page.evaluate(() => {
      window.__qaReportBlobs = [];
      const createObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = value => {
        if (value instanceof Blob && value.type === "application/pdf") {
          window.__qaReportBlobs.push(value);
        }
        return createObjectURL(value);
      };
    });
    await page.locator("#toast").evaluate(element => {
      element.classList.remove("show");
      element.textContent = "";
    });
    await page.locator("#generate-report").click();
    await page.waitForFunction(() =>
      window.__qaReportBlobs?.length > 0 ||
      (document.querySelector("#toast")?.classList.contains("show") &&
       Boolean(document.querySelector("#toast")?.textContent)),
      { timeout: 30000 }
    );
    const toastText = await page.locator("#toast").textContent();
    assert.ok(
      await page.evaluate(() => window.__qaReportBlobs?.length > 0),
      "Original MST PDF engine did not produce an application/pdf Blob. UI message: " + toastText
    );
    const report = await page.evaluate(async () => {
      const blob = window.__qaReportBlobs.at(-1);
      const header = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      return {
        type: blob.type,
        size: blob.size,
        header: new TextDecoder().decode(header),
        base64: btoa(binary)
      };
    });
    assert.equal(report.type, "application/pdf");
    assert.ok(report.size > 1000, "Original MST PDF engine should produce a non-empty PDF.");
    assert.equal(report.header, "%PDF-");
    const mstPdfBytes = Buffer.from(report.base64, "base64");
    await fs.writeFile(`${artifactDir}/${moduleId}${rank ? "-" + rank.replace(/[^A-Za-z0-9]+/g, "-") : ""}.pdf`, mstPdfBytes);
    const parsedMSTPdf = await PDFDocument.load(mstPdfBytes);
    assert.equal(parsedMSTPdf.getPageCount(), 3, "Original MST Form 001 report must contain exactly three pages.");
    for (const [index, pdfPage] of parsedMSTPdf.getPages().entries()) {
      const size = pdfPage.getSize();
      assert.ok(Math.abs(size.width - 595.304) < 1, `MST page ${index + 1} must retain A4 width.`);
      assert.ok(Math.abs(size.height - 841.89) < 1, `MST page ${index + 1} must retain A4 height.`);
    }
    await page.locator('[data-path="interviewer.name"]').fill("Capt. Roman Fedorov");
    await waitSaved();
    await page.evaluate(() => {
      window.__qaReportBlobs = [];
      const createObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = value => {
        if (value instanceof Blob && value.type === "application/pdf") window.__qaReportBlobs.push(value);
        return createObjectURL(value);
      };
      const toast = document.querySelector("#toast");
      if (toast) { toast.classList.remove("show"); toast.textContent = ""; }
    });
    await page.locator("#generate-report").click();
    await page.waitForFunction(() =>
      window.__qaReportBlobs?.length > 0 ||
      (document.querySelector("#toast")?.classList.contains("show") &&
       Boolean(document.querySelector("#toast")?.textContent)),
      { timeout: 30000 }
    );
    const signatureReportToast = await page.locator("#toast").textContent();
    assert.ok(
      await page.evaluate(() => window.__qaReportBlobs?.length > 0),
      "Original MST signature rendering failed: " + signatureReportToast
    );
    const signedMSTPdfBase64 = await page.evaluate(async () => {
      const blob = window.__qaReportBlobs.at(-1);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      return btoa(binary);
    });
    const signedMSTPdfBytes = Buffer.from(signedMSTPdfBase64, "base64");
    await fs.writeFile(`${artifactDir}/${moduleId}${rank ? "-" + rank.replace(/[^A-Za-z0-9]+/g, "-") : ""}-signed.pdf`, signedMSTPdfBytes);
    const signedMSTPdf = await PDFDocument.load(signedMSTPdfBytes);
    assert.equal(signedMSTPdf.getPageCount(), 3, "Signed MST Form 001 report must retain the same three-page layout.");
  } else {
    const expected = reportTargets[moduleId];
    const popupPromise = page.waitForEvent("popup", { timeout: 15000 });
    await page.locator("#generate-report").click();
    const reportPage = await popupPromise;
    await reportPage.waitForFunction(
      count => document.querySelectorAll(".print-page").length === count,
      expected.pages,
      { timeout: 15000 }
    );
    const footerText = (await reportPage.locator(".print-footer").allTextContents()).join(" ");
    assert.ok(footerText.includes(expected.footer),
      moduleId + " report must retain its approved Form 001 revision footer: " + footerText);
    assert.equal(await reportPage.locator(".print-page").count(), expected.pages);
    if (browserName === "chromium") {
      const printPdfBytes = await reportPage.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
      const parsedPrintPdf = await PDFDocument.load(printPdfBytes);
      assert.equal(parsedPrintPdf.getPageCount(), expected.pages,
        moduleId + " printed PDF page count must match the approved Form 001 layout.");
      for (const [index, pdfPage] of parsedPrintPdf.getPages().entries()) {
        const size = pdfPage.getSize();
        assert.ok(Math.abs(size.width - 595.28) < 1, moduleId + " page " + (index + 1) + " must retain A4 width.");
        assert.ok(Math.abs(size.height - 841.89) < 1, moduleId + " page " + (index + 1) + " must retain A4 height.");
      }
      await fs.writeFile(`${artifactDir}/${moduleId}.pdf`, printPdfBytes);
    }
    await reportPage.close();
  }

  await page.locator("#editor-back").click();
  await visible("#dashboard-layout");
  await page.locator('.sidebar-link[data-nav="register"]').click();
  await visible("#register-list");
  return name;
}

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  assert.ok(csp && csp.includes("default-src 'self'") && csp.includes("object-src 'none'") && csp.includes("script-src 'self'"),
    "Unified PWA must ship the restrictive baseline Content Security Policy");
  const inlineScripts = await page.locator("script:not([src])").count();
  assert.equal(inlineScripts, 0, "Unified PWA must not rely on inline JavaScript under the CSP");
  await visible("#vault-form");
  await page.locator("#vault-passphrase").fill("synthetic-browser-vault-passphrase");
  await page.locator("#vault-submit").click();
  try {
    await visible("#app-screen");
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      vaultMessage: document.querySelector("#vault-message")?.textContent,
      vaultHeading: document.querySelector("#vault-heading")?.textContent,
      appScreenHidden: document.querySelector("#app-screen")?.hidden,
      dashboardLayoutExists: Boolean(document.querySelector("#dashboard-layout"))
    }));
    throw new Error("Vault unlock did not reach the application screen. Diagnostics: " +
      JSON.stringify({ diagnostics, pageErrors, consoleErrors }) + " Original: " + error.message);
  }
  await visible("#dashboard-layout");
  assert.equal(await page.locator("#dashboard-total-count").textContent(), "0", "Dashboard total count must initialize from the Vault.");
  assert.equal(await page.locator("#dashboard-draft-count").textContent(), "0", "Dashboard draft count must initialize from the Vault.");
  assert.equal(await page.locator(".module-button").count(), 4, "Dashboard must show four independent interview modules.");
  assert.equal(await page.locator(".department-grid").count(), 0, "Dashboard must not split modules into Deck and Engine departments.");
  assert.equal(await page.locator(".sidebar-link").count(), 7, "Dashboard must expose the seven approved sidebar destinations.");
  await page.locator('.sidebar-link[data-nav="register"]').click();
  assert.ok((await page.locator('.sidebar-link[data-nav="register"]').getAttribute("class")).includes("active"),
    "Interview Register sidebar item must become active.");
  assert.equal(await page.locator("#register-panel").isVisible(), true, "Register screen must be visible after navigation.");
  assert.equal(await page.locator("#guidance-panel").isVisible(), false, "Other sections must be hidden on the Register screen.");
  assert.equal(await page.locator("#module-grid").isVisible(), false, "Module cards must not remain below the Register screen.");
  await page.locator('.sidebar-link[data-nav="guidance"]').click();
  assert.equal(await page.locator("#guidance-panel").isVisible(), true, "Guidance screen must replace Register.");
  assert.equal(await page.locator("#register-panel").isVisible(), false, "Register must be hidden when Guidance is active.");
  await page.locator('.sidebar-link[data-nav="new-interview"]').click();
  assert.ok((await page.locator('.sidebar-link[data-nav="new-interview"]').getAttribute("class")).includes("active"),
    "New Interview sidebar item must become active.");
  assert.equal(await page.locator("#module-grid").isVisible(), true, "New Interview screen must show the module selector.");
  assert.equal(await page.locator("#guidance-panel").isVisible(), false, "Guidance must be hidden on New Interview screen.");
  await page.locator('.sidebar-link[data-nav="dashboard"]').click();
  assert.equal(await page.locator("#dashboard-stats").isVisible(), true, "Dashboard overview must be visible.");
  assert.equal(await page.locator("#module-grid").isVisible(), false, "Dashboard must not duplicate the New Interview selector.");
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const registrations = await navigator.serviceWorker.getRegistrations();
    return registrations.some(registration => registration.active?.scriptURL.endsWith("/service-worker.js"));
  });
  const pwaMetadata = await page.evaluate(async () => {
    const response = await fetch("./manifest.webmanifest");
    const manifest = await response.json();
    return { status: response.status, startUrl: manifest.start_url, display: manifest.display,
      icon: manifest.icons?.[0]?.src };
  });
  assert.equal(pwaMetadata.status, 200);
  assert.equal(pwaMetadata.startUrl, expectedStartUrl);
  assert.equal(pwaMetadata.display, "standalone");
  assert.equal(pwaMetadata.icon, "./assets/unified-app-icon.svg");

  // The legacy MST reader must never create an absent source database.
  await page.locator('.sidebar-link[data-nav="migration"]').click();
  await page.locator("#legacy-mst-pin").fill("2468");
  await page.locator("#preview-mst-migration").click();
  await page.waitForFunction(() => {
    const message = document.querySelector("#legacy-mst-preview-message")?.textContent || "";
    return message.includes("No existing Master Interview RC20 Vault database") ||
      message.includes("cannot safely discover existing IndexedDB databases");
  });
  const legacyMSTDiscovery = await page.evaluate(async () => {
    if (typeof indexedDB.databases !== "function") return { supported: false, created: null };
    return {
      supported: true,
      created: (await indexedDB.databases()).some(database => database.name === "master-interview-v1")
    };
  });
  if (legacyMSTDiscovery.supported) {
    assert.equal(legacyMSTDiscovery.created, false,
      "Read-only MST migration preview must not create a legacy source database.");
  }

  await page.locator('.sidebar-link[data-nav="report-settings"]').click();
  const pngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 24;
    const context = canvas.getContext("2d");
    context.fillStyle = "#18324d";
    context.fillRect(0, 0, 64, 24);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(6, 18);
    context.quadraticCurveTo(20, 2, 32, 16);
    context.quadraticCurveTo(42, 24, 58, 5);
    context.stroke();
    return canvas.toDataURL("image/png");
  });
  const png = Buffer.from(pngDataUrl.split(",")[1], "base64");
  await page.locator("#mst-signature-file").setInputFiles({
    name: "synthetic-signature.png",
    mimeType: "image/png",
    buffer: png
  });
  await page.waitForFunction(() => {
    const status = document.querySelector("#mst-signature-status")?.textContent || "";
    return status.startsWith("Signature encrypted in this Vault.") ||
      status.startsWith("Signature save failed:");
  }, { timeout: 15000 });
  const signatureStatus = await page.locator("#mst-signature-status").textContent();
  assert.ok(signatureStatus.startsWith("Signature encrypted in this Vault."),
    "MST signature save failed: " + signatureStatus);
  assert.equal(await page.locator("#mst-signature-preview img").isVisible(), true);
  const initialSignatureImage = await page.locator("#mst-signature-preview img").evaluate(async image => {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight, dataUrlLength: image.currentSrc.length };
  });
  assert.equal(initialSignatureImage.width, 64);
  assert.equal(initialSignatureImage.height, 24);

  const names = [];
  names.push(await createAndEdit({
    moduleId: "CE",
    profileId: "CE_INITIAL",
    fieldPath: "experienceAssessment[0].remarks"
  }));
  names.push(await createAndEdit({
    moduleId: "EOW",
    profileId: "2E_WATCH",
    fieldPath: "experience[0]"
  }));
  names.push(await createAndEdit({
    moduleId: "OOW",
    profileId: "OOW_SECOND_OFFICER",
    fieldPath: "interviewPoints[0].comments"
  }));
  names.push(await createAndEdit({
    moduleId: "MST",
    profileId: "MST_RANK_SELECTION",
    rank: "Chief Officer",
    fieldPath: "initial.shipType"
  }));

  await page.locator('.sidebar-link[data-nav="register"]').click();
  const rows = page.locator("#register-list .register-row");
  assert.equal(await rows.count(), 4, "Register should contain all four synthetic module records.");

  // Verify candidate names are not persisted in plaintext IndexedDB envelopes.
  const sealedRecords = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("unified-seafarer-interview");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const values = await new Promise((resolve, reject) => {
      const tx = db.transaction(["sealedRecords", "privateAssets"], "readonly");
      const result = {};
      let completed = 0;
      const finish = () => { completed += 1; if (completed === 2) resolve(result); };
      const recordsRequest = tx.objectStore("sealedRecords").getAll();
      const assetsRequest = tx.objectStore("privateAssets").getAll();
      recordsRequest.onsuccess = () => { result.records = recordsRequest.result; finish(); };
      assetsRequest.onsuccess = () => { result.assets = assetsRequest.result; finish(); };
      recordsRequest.onerror = () => reject(recordsRequest.error);
      assetsRequest.onerror = () => reject(assetsRequest.error);
    });
    db.close();
    return values;
  });
  assert.equal(sealedRecords.records.length, 4);
  assert.equal(sealedRecords.assets.length, 1);
  const serializedEnvelopes = JSON.stringify(sealedRecords);
  for (const name of names) assert.equal(serializedEnvelopes.includes(name), false);
  assert.equal(serializedEnvelopes.includes("data:image/png"), false);

  await page.locator('.sidebar-link[data-nav="register"]').click();
  await page.locator("#register-search").fill("Synthetic");
  await page.locator("#lock-button").click();
  await visible("#vault-form");
  const lockedMarkup = await page.locator("#register-list").textContent();
  for (const name of names) assert.equal(lockedMarkup.includes(name), false);
  assert.equal(await page.locator("#register-search").inputValue(), "");
  assert.equal(await page.locator("#editor-content").textContent(), "");
  assert.equal(await page.locator("#mst-signature-preview img").count(), 0);
  await page.locator("#vault-passphrase").fill("synthetic-browser-vault-passphrase");
  await page.locator("#vault-submit").click();
  await visible("#app-screen");
  await page.waitForFunction(() =>
    (document.querySelector("#mst-signature-status")?.textContent || "").startsWith("Signature is encrypted in this Vault.")
  );
  await page.locator('.sidebar-link[data-nav="report-settings"]').click();
  assert.equal(await page.locator("#mst-signature-preview img").isVisible(), true);
  const restoredSignatureImage = await page.locator("#mst-signature-preview img").evaluate(async image => {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight, dataUrlLength: image.currentSrc.length };
  });
  assert.deepEqual(restoredSignatureImage, initialSignatureImage);
  await page.locator('.sidebar-link[data-nav="register"]').click();
  for (const name of names) {
    await page.locator("#register-search").fill(name);
    await page.waitForFunction(() => document.querySelectorAll("#register-list .register-row").length === 1);
    assert.ok((await page.locator("#register-list").textContent()).includes(name));
  }

  await page.locator('.sidebar-link[data-nav="backup"]').click();
  await page.locator("#backup-passphrase").fill("synthetic-backup-passphrase-2026");
  await page.locator("#backup-passphrase-confirm").fill("synthetic-backup-passphrase-2026");
  const [backupDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#create-backup").click()
  ]);
  const backupPath = "artifacts/synthetic-separate-profile-backup.json";
  await backupDownload.saveAs(backupPath);
  assert.ok((await fs.stat(backupPath)).size > 1000, "Encrypted browser backup must be generated.");

  const restoreContext = await browser.newContext();
  const restorePage = await restoreContext.newPage();
  restorePage.on("pageerror", error => pageErrors.push(error.message));
  await restorePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await restorePage.locator("#vault-restore-form").waitFor({ state: "visible" });
  await restorePage.locator("#restore-file").setInputFiles(backupPath);
  await restorePage.locator("#restore-backup-passphrase").fill("synthetic-backup-passphrase-2026");
  await restorePage.locator("#restore-vault-passphrase").fill("synthetic-browser-vault-passphrase");
  await restorePage.locator("#restore-vault-submit").click();
  await restorePage.locator("#app-screen").waitFor({ state: "visible" });
  await restorePage.locator('.sidebar-link[data-nav="register"]').click();
  await restorePage.locator("#register-list .register-row").first().waitFor({ state: "visible" });
  assert.equal(await restorePage.locator("#register-list .register-row").count(), 4,
    "Independent browser profile must restore all four synthetic module records.");
  for (const name of names) {
    await restorePage.locator("#register-search").fill(name);
    await restorePage.waitForFunction(() => document.querySelectorAll("#register-list .register-row").length === 1);
    assert.ok((await restorePage.locator("#register-list").textContent()).includes(name));
  }
  await restoreContext.close();

  const mobilePage = await context.newPage();
  await mobilePage.setViewportSize({ width: 390, height: 844 });
  mobilePage.on("pageerror", error => pageErrors.push(error.message));
  await mobilePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await mobilePage.locator("#vault-form").waitFor({ state: "visible" });
  await mobilePage.locator("#vault-passphrase").fill("synthetic-browser-vault-passphrase");
  await mobilePage.locator("#vault-submit").click();
  await mobilePage.locator("#app-screen").waitFor({ state: "visible" });
  await mobilePage.locator('.sidebar-link[data-nav="register"]').click();
  await mobilePage.locator("#register-list .register-row").first().waitFor({ state: "visible" });
  assert.equal(await mobilePage.locator("#register-list .register-row").count(), 4);
  const mobileDashboardWidth = await mobilePage.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth
  }));
  assert.ok(mobileDashboardWidth.document <= mobileDashboardWidth.viewport + 1 &&
    mobileDashboardWidth.body <= mobileDashboardWidth.viewport + 1,
    "Mobile dashboard must not introduce horizontal page overflow: " + JSON.stringify(mobileDashboardWidth));
  await mobilePage.locator('#register-list [data-open-record]').first().click();
  await mobilePage.locator("#editor-view").waitFor({ state: "visible" });
  const mobileEditorWidth = await mobilePage.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth
  }));
  assert.ok(mobileEditorWidth.document <= mobileEditorWidth.viewport + 1 &&
    mobileEditorWidth.body <= mobileEditorWidth.viewport + 1,
    "Mobile interview editor must not introduce horizontal page overflow: " + JSON.stringify(mobileEditorWidth));
  await mobilePage.locator("#editor-back").click();
  await mobilePage.locator("#dashboard-layout").waitFor({ state: "visible" });
  await mobilePage.close();

  assert.deepEqual(pageErrors, [], "Browser runtime should not emit uncaught page errors: " + JSON.stringify(pageErrors));
  process.stdout.write("Unified PWA browser smoke test passed: CE, EOW, OOW, MST, mobile layout, autosave, replacement, editable completion, register, encrypted signature asset, encrypted persistence, lock/unlock and independent-profile encrypted backup/restore.\n");
} finally {
  await context.close();
  await browser.close();
}
