import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ControllerContext } from "../useController";
import { Controller } from "../Controller";
import { DEFAULT_SETTINGS } from "../types";
import { SettingsDialog } from "./SettingsDialog";
import { PwaSettings } from "./PwaSettings";
import { pwaUpdates } from "../pwaUpdates";

it.each([false, true])("shows failed offline installation without a stuck installing message (existing copy: %s)", offlineReady => {
  const previous = pwaUpdates.state.get();
  try {
    pwaUpdates.state.set({ ...previous, status: "registered", offlineReady,
      error: "Offline files could not finish installing. Connect to the internet and check for updates again." });
    const html = renderToStaticMarkup(<PwaSettings />);
    expect(html).toContain(offlineReady ? "Offline files installed." : "Offline files are not installed yet.");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Check for update");
    expect(html).not.toContain("Installing offline files...");
  } finally { pwaUpdates.state.set(previous); }
});

describe("Settings Training libraries", () => {
  it("explains that full JSON backups include Training history and saved drills while retaining Solve CSV actions", () => {
    const controller = new Controller();
    const html = renderToStaticMarkup(<ControllerContext.Provider value={controller}>
      <SettingsDialog settings={DEFAULT_SETTINGS} onClose={() => {}} />
    </ControllerContext.Provider>);
    expect(html).toContain("Solves, Execution and Recognition Training history, saved drills and personal algorithms");
    expect(html).toContain("Full JSON backups");
    expect(html).toContain("Export JSON");
    expect(html).toContain("Export session CSV"); expect(html).toContain("Export all CSV");
  });

  it.each([
    ["full", "full"], ["2look", "full"], ["full", "2look"], ["2look", "2look"],
  ] as const)("renders independent OLL %s and PLL %s selects", (ollTrainingSet, pllTrainingSet) => {
    const controller = new Controller();
    const html = renderToStaticMarkup(
      <ControllerContext.Provider value={controller}>
        <SettingsDialog settings={{ ...DEFAULT_SETTINGS, ollTrainingSet, pllTrainingSet }} onClose={() => {}} />
      </ControllerContext.Provider>,
    );
    const ollSelect = html.match(/<select id="ollTrainingSet">(.*?)<\/select>/)?.[1];
    const pllSelect = html.match(/<select id="pllTrainingSet">(.*?)<\/select>/)?.[1];
    expect(html).toContain('for="ollTrainingSet">OLL training set');
    expect(html).toContain('for="pllTrainingSet">PLL training set');
    expect(ollSelect).toContain(`<option value="${ollTrainingSet}" selected="">`);
    expect(pllSelect).toContain(`<option value="${pllTrainingSet}" selected="">`);
    expect(ollSelect).toContain("Full OLL (57 cases)");
    expect(ollSelect).toContain("2-Look OLL (10 cases)");
    expect(pllSelect).toContain("Full PLL (21 cases)");
    expect(pllSelect).toContain("2-Look PLL (6 cases)");
    expect(html).toContain("Training case libraries only. Solve analysis is unchanged.");
  });
});

it("shows independent date, clock and time zone settings with a UTC preview", () => {
  const settings = { ...DEFAULT_SETTINGS, dateFormat: "yyyy-mm-dd", timeFormat: "24h", timeZone: "UTC" } as const;
  const html = renderToStaticMarkup(<ControllerContext.Provider value={new Controller()}><SettingsDialog settings={settings} onClose={() => {}} /></ControllerContext.Provider>);
  expect(html).toContain('for="dateFormat">Date format');
  expect(html).toContain('for="timeFormat">Time format');
  expect(html).toContain('for="timeZone">Time zone');
  expect(html).toContain('value="UTC" selected=""');
  expect(html).toContain("Autodetect (");
  expect(html).toContain("2026-10-06, 14:30:00");
});

it("explains the automatic slow-solve policy and offers exclusion, DNF and Off", () => {
  const html = renderToStaticMarkup(<ControllerContext.Provider value={new Controller()}><SettingsDialog settings={DEFAULT_SETTINGS} onClose={() => {}} /></ControllerContext.Provider>);
  expect(html).toContain('for="slowSolveThreshold">Threshold (times usual time)');
  expect(html).toContain('value="exclude" selected=""');
  expect(html).toContain("Count as DNF"); expect(html).toContain("Off - count normally");
  expect(html).toContain("previous 20 counted, finished solves in the same session");
  expect(html).toContain("Needs at least 5 baseline solves"); expect(html).toContain("existing and future solves");
});
it("offers Gyro view independently of main gyro stabilization", () => {
  const html = renderToStaticMarkup(<ControllerContext.Provider value={new Controller()}>
    <SettingsDialog settings={{ ...DEFAULT_SETTINGS, visualization: "3D", showGyroView: true, useGyroscope: false }} onClose={() => {}} />
  </ControllerContext.Provider>);
  expect(html).toContain("Gyro view");
  expect(html).toContain("Shows a small cube following the physical gyro continuously.");
  expect(html).not.toContain("Back view");
  expect(html).toContain("before turns start timing");
  expect(html).toContain("Use Reset gyro when ready.");
  const row = html.split('class="switch-row"').find(part => part.includes('class="title">Gyro view'))!;
  expect(row).toContain('checked=""'); expect(row).not.toContain('disabled=""');
});

it("explains automatic offline use, Bluefy capability and local-history backups", () => {
  const html = renderToStaticMarkup(<ControllerContext.Provider value={new Controller()}>
    <SettingsDialog settings={DEFAULT_SETTINGS} onClose={() => {}} />
  </ControllerContext.Provider>);
  expect(html).toContain("Offline app and updates");
  expect(html).toContain("Check for update");
  expect(html).toContain("Bluefy");
  expect(html).toContain("Install on iPhone");
  expect(html).toContain("Open as Web App");
  expect(html).toContain("JSON backup regularly");
  expect(html).not.toContain("Offline mode");
});
