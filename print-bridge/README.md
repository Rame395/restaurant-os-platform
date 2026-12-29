# Local Silent Print Bridge (`print-bridge`)

Zero-dependency Node.js relay (Node 20+) for counter PCs or Raspberry Pi devices to silently print Kitchen (`KOT`) and Bar (`BOT`) thermal slips over LAN (`tcp://IP:9100`) or USB/shared printers without browser popups.

## Setup (3 Minutes)

1. Open `/admin` → **Settings & Displays** → **Device Tokens (Hall TV & Print Bridge)**.
2. Choose purpose **`Print Bridge`**, name it (e.g., `Main Counter Printer`), click **Issue token**, and copy the `sbk_disp_...` token.
3. Copy `.env.example` to `.env` inside `print-bridge/` and set:
   ```env
   API_BASE_URL=http://localhost:4000
   DEVICE_TOKEN=sbk_disp_your_token_here
   PRINTER_DEFAULT_URI=tcp://192.168.1.200:9100
   ```
   - For testing without hardware, leave `PRINTER_DEFAULT_URI=dry-run`.
   - For two separate printers (Kitchen vs Bar), also set `PRINTER_KOT_URI` and `PRINTER_BOT_URI`.
   - For Windows shared USB printers, share the thermal printer in Windows Printers (`Xprinter`) and use `PRINTER_DEFAULT_URI=file://\\localhost\Xprinter`.
4. Start the bridge:
   ```powershell
   node bridge.mjs
   ```

## Alternative Zero-Install Browser Mode

If you don't want to run this relay script, open **`/print-station`** on Chrome/Edge launched with `--kiosk-printing` and turn **Auto-Print: ON**.
