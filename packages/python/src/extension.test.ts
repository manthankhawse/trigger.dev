import { describe, it, expect, vi, beforeEach } from "vitest";

// We test the internal logic of PythonExtension by mocking the BuildContext
// and capturing what gets passed to context.addLayer().

// Mock fs and the @trigger.dev/build/internal module before importing extension
vi.mock("node:fs", () => ({
    default: {
        existsSync: vi.fn(() => true),
        readFileSync: vi.fn(() => "numpy\npandas\n"),
    },
}));

vi.mock("@trigger.dev/build/internal", () => ({
    addAdditionalFilesToBuild: vi.fn(async () => { }),
}));

// Import after mocks are set up
const { pythonExtension } = await import("./extension.js");

// Minimal mock for BuildContext
function makeMockContext(target: "deploy" | "dev" = "deploy") {
    const layers: any[] = [];
    return {
        target,
        logger: {
            debug: vi.fn(),
            warn: vi.fn(),
            info: vi.fn(),
        },
        addLayer: vi.fn((layer: any) => layers.push(layer)),
        _layers: layers,
    };
}

// Minimal mock for BuildManifest
const mockManifest = {} as any;

describe("pythonExtension", () => {
    describe("without pythonVersion (default behaviour)", () => {
        it("generates instructions using system python3", async () => {
            const ext = pythonExtension();
            const ctx = makeMockContext();

            await ext.onBuildComplete!(ctx as any, mockManifest);

            expect(ctx.addLayer).toHaveBeenCalledTimes(1);
            const layer = ctx._layers[0];
            expect(layer.id).toBe("python-installation");

            const instructions = layer.image.instructions.join("\n");
            expect(instructions).toContain("python3 python3-pip python3-venv");
            expect(instructions).toContain("python3 -m venv /opt/venv");
            expect(instructions).not.toContain("deadsnakes");
            expect(instructions).not.toContain("add-apt-repository");
        });
    });

    describe("with pythonVersion specified", () => {
        it("generates instructions using deadsnakes PPA for python3.12", async () => {
            const ext = pythonExtension({ pythonVersion: "3.12" });
            const ctx = makeMockContext();

            await ext.onBuildComplete!(ctx as any, mockManifest);

            expect(ctx.addLayer).toHaveBeenCalledTimes(1);
            const layer = ctx._layers[0];
            expect(layer.id).toBe("python-installation");

            const instructions = layer.image.instructions.join("\n");
            expect(instructions).toContain("deadsnakes");
            expect(instructions).toContain("add-apt-repository");
            expect(instructions).toContain("python3.12");
            expect(instructions).toContain("python3.12-venv");
            expect(instructions).toContain("python3.12 -m venv /opt/venv");
            // Should NOT fall back to default python3 install
            expect(instructions).not.toContain("python3-pip");
        });

        it("generates instructions using deadsnakes PPA for python3.10", async () => {
            const ext = pythonExtension({ pythonVersion: "3.10" });
            const ctx = makeMockContext();

            await ext.onBuildComplete!(ctx as any, mockManifest);

            const instructions = ctx._layers[0].image.instructions.join("\n");
            expect(instructions).toContain("python3.10");
            expect(instructions).toContain("python3.10 -m venv /opt/venv");
        });

        it("sets PYTHON_BIN_PATH to /opt/venv/bin/python in deploy env", async () => {
            const ext = pythonExtension({ pythonVersion: "3.12" });
            const ctx = makeMockContext();

            await ext.onBuildComplete!(ctx as any, mockManifest);

            const layer = ctx._layers[0];
            expect(layer.deploy.env.PYTHON_BIN_PATH).toBe("/opt/venv/bin/python");
        });
    });

    describe("pythonVersion validation", () => {
        it("throws on major-only version like '3'", () => {
            expect(() => pythonExtension({ pythonVersion: "3" })).toThrow(
                /Invalid pythonVersion format/
            );
        });

        it("throws on non-numeric input like 'abc'", () => {
            expect(() => pythonExtension({ pythonVersion: "abc" })).toThrow(
                /Invalid pythonVersion format/
            );
        });

        it("throws on three-part version like '3.12.1'", () => {
            expect(() => pythonExtension({ pythonVersion: "3.12.1" })).toThrow(
                /Invalid pythonVersion format/
            );
        });

        it("accepts valid MAJOR.MINOR format", () => {
            expect(() => pythonExtension({ pythonVersion: "3.12" })).not.toThrow();
            expect(() => pythonExtension({ pythonVersion: "3.9" })).not.toThrow();
        });
    });

    describe("existing option constraints", () => {
        it("throws when both requirements and requirementsFile are specified", () => {
            expect(() =>
                pythonExtension({
                    requirements: ["numpy"],
                    requirementsFile: "requirements.txt",
                })
            ).toThrow("Cannot specify both requirements and requirementsFile");
        });
    });

    describe("dev target", () => {
        it("skips layer generation in dev mode", async () => {
            const ext = pythonExtension({ pythonVersion: "3.12" });
            const ctx = makeMockContext("dev");

            await ext.onBuildComplete!(ctx as any, mockManifest);

            expect(ctx.addLayer).not.toHaveBeenCalled();
        });
    });
});
