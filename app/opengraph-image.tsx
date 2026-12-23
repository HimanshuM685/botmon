import { ImageResponse } from "next/og";

export const alt = "botmon. Stop guessing. Read the room.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#fff", color: "#141414" }}>
        <div style={{ fontSize: 40, fontWeight: 600 }}>botmon</div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 124, lineHeight: 1, letterSpacing: -5, fontWeight: 600 }}>
          <span>Stop guessing.</span>
          <span>Read the room.</span>
        </div>
        <div style={{ fontSize: 32, color: "#555" }}>An honest read on where things stand, from your own chat.</div>
      </div>
    ),
    size,
  );
}
