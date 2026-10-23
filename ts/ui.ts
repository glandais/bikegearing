import BikeGearingInteractive from "./interactive.js";
import { roundHuman } from "./math.js";
import BikeGearingState from "./state.js";
import {
  BikeGearingInputCheckbox,
  BikeGearingInputRange,
  BikeGearingInputSelect,
} from "./ui_input.js";
import RatioFinderUi from "./ratio_finder_ui.js";
import type { GearInfo, ModeId, Point } from "./types.js";
import {
  CASSETTE_PRESETS,
  CHAINRING_PRESETS,
  DRIVETRAIN_PRESETS,
  RD_PRESETS,
} from "./derailleur/presets.js";
import { requiredCapacity } from "./derailleur/gearing.js";

// Forward reference for BikeGearingMain to avoid circular dependency
interface MainInterface {
  resetState(): void;
  resetComputer(): void;
  compute0(): void;
  drawIfPaused(): void;
  setMode(m: ModeId): void;
  shift(s: "front" | "rear", d: number): void;
  shiftTo(fi: number, ri: number): void;
  gearTable(): GearInfo[][];
}

type InputType =
  | BikeGearingInputRange
  | BikeGearingInputCheckbox
  | BikeGearingInputSelect;

export default class BikeGearingUi {
  state: BikeGearingState;
  main: MainInterface;
  interactive: BikeGearingInteractive;

  inputs: InputType[] = [];
  ratioFinder: RatioFinderUi;

  sidebar: HTMLElement | null = null;
  sidebarHeader: HTMLElement | null = null;
  sidebarContent: HTMLElement | null = null;
  sidebarHeaderButton: HTMLElement | null = null;
  sideBarVisible: boolean = true;

  initialSidebarContentHeight: number = 0;
  initialSidebarContentWidth: number = 0;
  initialSidebarHeight: number = 0;
  bodyHeight: number = 0;

  // Bounds for dragging
  sidebarMinLeft: number = 0;
  sidebarMaxLeft: number = 0;
  sidebarMinTop: number = 0;
  sidebarMaxTop: number = 0;

  dragStart: Point | undefined;

  /** signature of the rendered derailleur gear table */
  gearTableSignature: string = "";

  constructor(
    state: BikeGearingState,
    main: MainInterface,
    interactive: BikeGearingInteractive
  ) {
    this.state = state;
    this.main = main;
    this.interactive = interactive;

    this.initInputs();
    this.initDerailleurInputs();

    this.ratioFinder = new RatioFinderUi(state, main, () => this.update());
  }

  init(): void {
    const resetBtn = document.getElementById("resetState");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => this.resetState());
    }

    this.sidebar = document.getElementById("sidebar");
    this.sidebarHeader = document.getElementById("sidebar-header");
    this.sidebarContent = document.getElementById("sidebar-content");

    if (this.sidebarHeader) {
      this.sidebarHeader.addEventListener("mousedown", (e) =>
        this.onSidebarDown(e)
      );
      this.sidebarHeader.addEventListener("touchstart", (e) =>
        this.onSidebarDown(e)
      );
    }

    this.sidebarHeaderButton = document.getElementById("sidebar-header-button");
    if (this.sidebarHeaderButton) {
      this.sidebarHeaderButton.addEventListener("click", () =>
        this.switchSidebar()
      );
      this.sidebarHeaderButton.addEventListener("touchend", () =>
        this.switchSidebar()
      );
    }

    window.addEventListener("resize", () => this.onResize());

    // Initialize ratio finder modal before measuring sidebar dimensions
    this.ratioFinder.init();
    // The chainring finder is a fixed gear tool
    document
      .getElementById("openRatioFinder")
      ?.parentElement?.classList.add("fixed-only");

    this.initDerailleurButtons();

    if (this.sidebarContent && this.sidebar) {
      const sidebarContentRect = this.sidebarContent.getBoundingClientRect();
      this.initialSidebarContentHeight = sidebarContentRect.height;
      this.initialSidebarContentWidth = sidebarContentRect.width;
      const sidebarRect = this.sidebar.getBoundingClientRect();
      this.initialSidebarHeight = sidebarRect.height;
      this.sidebarContent.style.height = this.initialSidebarContentHeight + "px";

      const bodyRect = document.body.getBoundingClientRect();
      if (bodyRect.height < this.initialSidebarContentHeight) {
        this.sideBarVisible = false;
      }
      if (bodyRect.width < 2 * this.initialSidebarContentWidth) {
        this.sideBarVisible = false;
        this.sidebar.style.top = bodyRect.height + "px";
      }
      this.onSidebarVisibleChanged();
      if (this.sideBarVisible) {
        this.interactive.onSidebar(sidebarRect.width);
      }
    }
  }

  initInputs(): void {
    this.inputs.push(
      new BikeGearingInputRange(
        "halfLinkChain",
        (v) => roundHuman(parseFloat(v), 1) + "%",
        () => this.state.halfLinkChain,
        (v) => {
          this.state.halfLinkChain = v;
          this.main.compute0();
          this.updateDerailleur();
        },
        (v) => 12.7 * ((100.0 + v) / 100.0),
        (v) => (100.0 * v) / 12.7 - 100
      )
    );
    this.inputs.push(
      new BikeGearingInputRange(
        "simulationSpeed",
        (v) => roundHuman(parseFloat(v), 0) + "%",
        () => this.state.simulationSpeed,
        (v) => (this.state.simulationSpeed = v),
        (v) => v / 100.0,
        (v) => v * 100.0
      )
    );

    this.inputs.push(
      new BikeGearingInputRange(
        "rotationSpeed",
        (v) => roundHuman(parseFloat(v), 1) + "rpm",
        () => this.state.rotationSpeed,
        (v) => (this.state.rotationSpeed = v)
      )
    );
    this.inputs.push(
      new BikeGearingInputRange(
        "f",
        (v) => "" + v,
        () => this.state.f,
        (v) => {
          this.state.f = v;
          this.main.resetComputer();
        }
      )
    );
    this.inputs.push(
      new BikeGearingInputRange(
        "r",
        (v) => "" + v,
        () => this.state.r,
        (v) => {
          this.state.r = v;
          this.main.resetComputer();
        }
      )
    );

    this.inputs.push(
      new BikeGearingInputRange(
        "cl",
        (v) => "" + v,
        () => this.state.cl,
        (cl) => this.setCl(cl)
      )
    );

    let cs1: BikeGearingInputRange;
    let cs2: BikeGearingInputRange;
    cs1 = new BikeGearingInputRange(
      "cs1",
      () => roundHuman(this.state.cs, 2) + "mm",
      () => Math.floor(this.state.cs),
      (v) => {
        this.state.cs = v;
        cs2.reset();
        this.main.compute0();
        this.updateDerailleur();
      }
    );
    cs2 = new BikeGearingInputRange(
      "cs2",
      () => roundHuman(this.state.cs, 2) + "mm",
      () => 100.0 * (this.state.cs - Math.floor(this.state.cs)),
      (v) => {
        this.state.cs = Math.floor(this.state.cs) + v / 100;
        cs1.reset();
        this.main.compute0();
        this.updateDerailleur();
      }
    );
    this.inputs.push(cs1, cs2);

    this.inputs.push(
      new BikeGearingInputCheckbox(
        "doDrawWheel",
        () => this.state.doDrawWheel,
        (v) => {
          this.state.doDrawWheel = v;
          this.main.drawIfPaused();
        }
      )
    );
    this.inputs.push(
      new BikeGearingInputCheckbox(
        "switchPause",
        () => this.state.paused,
        (v) => {
          this.state.paused = v;
          if (this.state.paused) {
            this.state.fps = 0;
          }
          this.main.drawIfPaused();
        }
      )
    );
    this.inputs.push(
      new BikeGearingInputCheckbox(
        "switchDebug",
        () => this.state.debug,
        (v) => {
          this.state.debug = v;
          this.main.drawIfPaused();
        }
      )
    );
    this.inputs.push(
      new BikeGearingInputCheckbox(
        "followRivet",
        () => this.state.followRivet,
        (v) => {
          this.state.followRivet = v;
          this.main.drawIfPaused();
        }
      )
    );
  }

  update(): void {
    this.inputs.forEach((input) => input.reset());
    this.updateDerailleur();
  }

  initDerailleurInputs(): void {
    const drv = this.state.drv;

    this.inputs.push(
      new BikeGearingInputSelect(
        "mode",
        () => this.state.mode,
        (v) => this.main.setMode(v === "derailleur" ? "derailleur" : "fixed")
      )
    );

    const applyPreset = (apply: () => void, rechain: boolean): void => {
      apply();
      if (rechain) {
        drv.chainLinks = drv.recommendedChainLinks(this.state.cs);
      }
      this.main.resetComputer();
      this.update();
    };

    const drivetrain = new BikeGearingInputSelect(
      "drvDrivetrainPreset",
      () => drv.drivetrainPresetId,
      (v) => {
        if (v !== "custom") {
          applyPreset(() => drv.applyDrivetrainPreset(v), true);
        }
      }
    );
    drivetrain.setOptions([
      ...DRIVETRAIN_PRESETS.map((p): [string, string] => [p.id, p.label]),
      ["custom", "Custom"],
    ]);
    const rings = new BikeGearingInputSelect(
      "drvRingsPreset",
      () => drv.ringsPresetId,
      (v) => applyPreset(() => drv.applyRings(v), true)
    );
    rings.setOptions(Object.keys(CHAINRING_PRESETS).map((k) => [k, k]));
    const cassette = new BikeGearingInputSelect(
      "drvCassettePreset",
      () => drv.cassettePresetId,
      (v) => applyPreset(() => drv.applyCassette(v), true)
    );
    cassette.setOptions(Object.keys(CASSETTE_PRESETS).map((k) => [k, k]));
    const rd = new BikeGearingInputSelect(
      "drvRdPreset",
      () => drv.rdPresetId,
      (v) => applyPreset(() => drv.applyRd(v), false)
    );
    rd.setOptions(
      Object.entries(RD_PRESETS).map(([k, p]): [string, string] => [k, p.label])
    );
    this.inputs.push(drivetrain, rings, cassette, rd);

    this.inputs.push(
      new BikeGearingInputRange(
        "drvChainLinks",
        (v) => "" + v,
        () => drv.chainLinks,
        (v) => {
          drv.chainLinks = 2 * Math.round(v / 2);
          this.main.compute0();
          this.updateDerailleur();
        }
      ),
      new BikeGearingInputRange(
        "drvCageLength",
        (v) => v + "mm",
        () => drv.cageLength,
        (v) => {
          drv.cageLength = v;
          this.main.compute0();
          this.updateDerailleur();
        }
      ),
      new BikeGearingInputRange(
        "drvBGap",
        (v) => v + "mm",
        () => drv.bGap,
        (v) => {
          drv.bGap = v;
          this.main.compute0();
          this.updateDerailleur();
        }
      ),
      new BikeGearingInputRange(
        "drvGuideAngle",
        (v) => v + "\u00B0",
        () => drv.guideAngleDeg,
        (v) => {
          drv.guideAngleDeg = v;
          this.main.compute0();
          this.updateDerailleur();
        }
      )
    );
  }

  initDerailleurButtons(): void {
    const bind = (id: string, action: () => void): void => {
      document.getElementById(id)?.addEventListener("click", action);
    };
    bind("drvFrontDown", () => this.main.shift("front", -1));
    bind("drvFrontUp", () => this.main.shift("front", 1));
    bind("drvRearEasier", () => this.main.shift("rear", 1));
    bind("drvRearHarder", () => this.main.shift("rear", -1));
    bind("drvAutoChain", () => {
      this.state.drv.chainLinks = this.state.drv.recommendedChainLinks(
        this.state.cs
      );
      this.main.compute0();
      this.update();
    });

    document.getElementById("drvGearTable")?.addEventListener("click", (e) => {
      const cell = (e.target as HTMLElement).closest("[data-fi]");
      if (cell instanceof HTMLElement) {
        const fi = parseInt(cell.dataset.fi ?? "", 10);
        const ri = parseInt(cell.dataset.ri ?? "", 10);
        if (!isNaN(fi) && !isNaN(ri)) {
          this.main.shiftTo(fi, ri);
        }
      }
    });

    // Arrow keys move a focused slider: release the focus on canvas use
    document.getElementById("canvas")?.addEventListener("pointerdown", () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    });

    window.addEventListener("keydown", (e) => this.onKeyDown(e));
    // a select keeps focus after a choice and would swallow the shift keys
    document.addEventListener("change", (e) => {
      if (e.target instanceof HTMLSelectElement) {
        e.target.blur();
      }
    });
  }

  onKeyDown(e: KeyboardEvent): void {
    if (this.state.mode !== "derailleur") {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) {
      return;
    }
    const target = e.target;
    if (
      target instanceof HTMLElement &&
      ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)
    ) {
      return;
    }
    if (this.ratioFinder.isOpen()) {
      return;
    }
    let handled = true;
    switch (e.key) {
      case "ArrowUp":
      case "w":
      case "W":
        this.main.shift("front", 1);
        break;
      case "ArrowDown":
      case "s":
      case "S":
        this.main.shift("front", -1);
        break;
      case "ArrowLeft":
      case "a":
      case "A":
        this.main.shift("rear", 1);
        break;
      case "ArrowRight":
      case "d":
      case "D":
        this.main.shift("rear", -1);
        break;
      default:
        handled = false;
    }
    if (handled) {
      e.preventDefault();
    }
  }

  setText(id: string, text: string): void {
    const el = document.getElementById(id);
    if (el) {
      el.innerText = text;
    }
  }

  setDisabled(id: string, disabled: boolean): void {
    const el = document.getElementById(id);
    if (el instanceof HTMLButtonElement) {
      el.disabled = disabled;
    }
  }

  updateDerailleur(): void {
    const state = this.state;
    const drv = state.drv;
    const fi = drv.frontShift ? drv.frontShift.toIndex : drv.frontIndex;
    const ri = drv.rearShift ? drv.rearShift.toIndex : drv.rearIndex;
    const nF = drv.chainrings.length;
    const nR = drv.cassette.length;

    this.setText("drvFrontValue", drv.chainrings[fi] + "T (" + (fi + 1) + "/" + nF + ")");
    this.setText("drvRearValue", drv.cassette[ri] + "T (" + (ri + 1) + "/" + nR + ")");
    this.setDisabled("drvFrontDown", fi <= 0);
    this.setDisabled("drvFrontUp", fi >= nF - 1);
    this.setDisabled("drvRearEasier", ri >= nR - 1);
    this.setDisabled("drvRearHarder", ri <= 0);

    const rec = drv.recommendedChainLinks(state.cs);
    this.setText("drvChainRec", "rec. " + rec);

    this.updateGearTable(fi, ri);
    this.updateWarnings(rec);
  }

  updateGearTable(fi: number, ri: number): void {
    const table = document.getElementById("drvGearTable");
    if (!table) {
      return;
    }
    const state = this.state;
    const drv = state.drv;
    const signature = [
      drv.chainrings.join(","),
      drv.cassette.join(","),
      drv.chainLinks,
      state.cs,
      state.halfLinkChain,
      drv.cageLength,
      drv.bGap,
      drv.guideAngleDeg,
    ].join("|");
    if (signature !== this.gearTableSignature && state.mode === "derailleur") {
      this.gearTableSignature = signature;
      const gears = this.main.gearTable();
      table.innerHTML = "";
      table.style.gridTemplateColumns =
        "auto repeat(" + drv.cassette.length + ", 1fr)";
      const corner = document.createElement("div");
      corner.className = "header";
      table.appendChild(corner);
      for (const teeth of drv.cassette) {
        const header = document.createElement("div");
        header.className = "header";
        header.innerText = "" + teeth;
        table.appendChild(header);
      }
      // big ring at the top, smallest cog on the left
      for (let f = gears.length - 1; f >= 0; f--) {
        const header = document.createElement("div");
        header.className = "header";
        header.innerText = "" + drv.chainrings[f];
        table.appendChild(header);
        gears[f].forEach((gear, r) => {
          const cell = document.createElement("div");
          cell.dataset.fi = "" + f;
          cell.dataset.ri = "" + r;
          cell.innerText = gear.ratio.toFixed(2);
          cell.title =
            gear.front +
            "x" +
            gear.rear +
            " \u00B7 " +
            gear.developmentM.toFixed(2) +
            " m \u00B7 " +
            gear.gearInches.toFixed(1) +
            " in";
          if (gear.crossChain) {
            cell.classList.add("cross");
            cell.title += " \u00B7 cross-chain";
          }
          if (gear.status === "chainTooShort" || gear.status === "invalid") {
            cell.classList.add("short");
            cell.title += " \u00B7 chain too short";
          } else if (gear.status === "chainTooLong") {
            cell.classList.add("slack");
            cell.title += " \u00B7 chain too long";
          }
          table.appendChild(cell);
        });
      }
    }
    table.querySelectorAll("[data-fi]").forEach((cell) => {
      if (cell instanceof HTMLElement) {
        cell.classList.toggle(
          "current",
          cell.dataset.fi === "" + fi && cell.dataset.ri === "" + ri
        );
      }
    });
  }

  updateWarnings(rec: number): void {
    const container = document.getElementById("drvWarnings");
    if (!container) {
      return;
    }
    const drv = this.state.drv;
    const capacity = requiredCapacity(drv.chainrings, drv.cassette);
    const maxCog = Math.max(...drv.cassette);
    const warnings: string[] = [];
    if (capacity > drv.ratedCapacity) {
      warnings.push(
        "Capacity needed " + capacity + "T > rated " + drv.ratedCapacity + "T"
      );
    }
    if (maxCog > drv.ratedMaxCog) {
      warnings.push(
        "Max cog " + maxCog + "T > rated " + drv.ratedMaxCog + "T"
      );
    }
    if (drv.chainLinks < rec) {
      warnings.push("Chain shorter than recommended (" + drv.chainLinks + " < " + rec + ")");
    } else if (drv.chainLinks > rec) {
      warnings.push("Chain longer than recommended (" + drv.chainLinks + " > " + rec + ")");
    }
    container.innerHTML = "";
    const lines: [string, string][] =
      warnings.length > 0
        ? warnings.map((w): [string, string] => ["warn", w])
        : [["ok", "OK: capacity " + capacity + "T / " + drv.ratedCapacity + "T"]];
    for (const [cls, text] of lines) {
      const line = document.createElement("div");
      line.className = cls;
      line.innerText = text;
      container.appendChild(line);
    }
  }

  setCl(cl: number): void {
    const state = this.state;
    const dcl = cl - state.cl;
    const df = this.state.getRivetIndex(state.fru - state.frb);
    const dr = this.state.getRivetIndex(state.rrb - state.rru);
    state.cl = cl;
    if (state.rotationSpeed > 0) {
      state.frb = state.frb + dcl;
      state.fru = state.frb + df;
      state.rru = state.rrb - dr;
    } else {
      state.rru = state.rru + dcl;
      state.rrb = state.rru + dr;
      state.frb = state.fru - df;
    }
    this.main.compute0();
  }

  resetState(): void {
    this.main.resetState();
  }

  getEventLocation(e: MouseEvent | TouchEvent): Point | undefined {
    if ("touches" in e && e.touches && e.touches.length === 1) {
      return {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    } else if ("clientX" in e && e.clientX && e.clientY) {
      return {
        x: e.clientX,
        y: e.clientY,
      };
    }
    return undefined;
  }

  onResize(): void {
    this.computeSideBarBounds();
    if (!this.sidebar) return;

    let left = this.sidebar.offsetLeft;
    let top = this.sidebar.offsetTop;
    left = Math.max(this.sidebarMinLeft, Math.min(this.sidebarMaxLeft, left));
    top = Math.max(this.sidebarMinTop, Math.min(this.sidebarMaxTop, top));
    this.sidebar.style.left = left + "px";
    this.sidebar.style.top = top + "px";

    if (this.sideBarVisible && this.sidebarContent) {
      if (this.bodyHeight < this.initialSidebarHeight) {
        const sidebarContentHeight =
          this.initialSidebarContentHeight -
          (this.initialSidebarHeight - this.bodyHeight);
        this.sidebarContent.style.height = sidebarContentHeight + "px";
      } else {
        this.sidebarContent.style.height =
          this.initialSidebarContentHeight + "px";
      }
    }
  }

  computeSideBarBounds(): void {
    if (!this.sidebar) return;
    const bodyRect = document.body.getBoundingClientRect();
    const sidebarRect = this.sidebar.getBoundingClientRect();
    this.bodyHeight = bodyRect.height;
    this.sidebarMinLeft = bodyRect.x;
    this.sidebarMaxLeft = bodyRect.x + bodyRect.width - sidebarRect.width;
    this.sidebarMinTop = bodyRect.y;
    this.sidebarMaxTop = bodyRect.y + bodyRect.height - sidebarRect.height;
  }

  onSidebarDown(e: MouseEvent | TouchEvent): void {
    e.preventDefault();
    this.dragStart = this.getEventLocation(e);
    this.computeSideBarBounds();
    if (this.dragStart) {
      document.onmouseup = () => this.onWindowMouseUp();
      document.ontouchend = () => this.onWindowMouseUp();
      document.onmousemove = (e) => this.onWindowMouseMove(e);
      document.ontouchmove = (e) => this.onWindowMouseMove(e);
    }
  }

  onWindowMouseMove(e: MouseEvent | TouchEvent): void {
    e.preventDefault();
    const dragEnd = this.getEventLocation(e);
    if (dragEnd && this.dragStart && this.sidebar) {
      let left = this.sidebar.offsetLeft + dragEnd.x - this.dragStart.x;
      let top = this.sidebar.offsetTop + dragEnd.y - this.dragStart.y;
      left = Math.max(this.sidebarMinLeft, Math.min(this.sidebarMaxLeft, left));
      top = Math.max(this.sidebarMinTop, Math.min(this.sidebarMaxTop, top));
      this.sidebar.style.left = left + "px";
      this.sidebar.style.top = top + "px";
      this.dragStart = dragEnd;
    }
  }

  onWindowMouseUp(): void {
    // Legacy cleanup for older event handling
    document.onmouseup = null;
    document.ontouchend = null;
    document.onmousemove = null;
    document.ontouchmove = null;
  }

  switchSidebar(): void {
    this.sideBarVisible = !this.sideBarVisible;
    this.onSidebarVisibleChanged();
  }

  onSidebarVisibleChanged(): void {
    if (!this.sidebarContent || !this.sidebarHeaderButton) return;

    if (this.sideBarVisible) {
      this.sidebarContent.style.height = "100%";
      this.sidebarHeaderButton.innerText = "\u25B2";
      this.sidebarContent.style.height =
        this.initialSidebarContentHeight + "px";
    } else {
      this.sidebarContent.style.height = "0px";
      this.sidebarHeaderButton.innerText = "\u25BC";
      this.sidebarContent.style.height = "0px";
    }
    this.onResize();
  }
}
