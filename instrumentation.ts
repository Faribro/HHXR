export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { warmupEngineOnBoot } = await import("./lib/sheetsEngine");
    warmupEngineOnBoot();
  }
}
