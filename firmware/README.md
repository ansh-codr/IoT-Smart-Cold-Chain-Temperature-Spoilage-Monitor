# ESP32 ColdChain IQ Firmware Setup

## Hardware Wiring

| Component | ESP32 Pin | Notes |
|---|---|---|
| DS18B20 | GPIO 14 | 1-Wire data with 4.7kΩ pull-up resistor to 3.3V |
| DHT22 | GPIO 27 | Ambient temperature + humidity |
| MQ-135 | GPIO 34 | Analog VOC gas ADC (12-bit, 0–4095) |
| Active Buzzer | GPIO 25 | Red wire → GPIO 25, Black wire → GND |

## Required Arduino Libraries

Install via **Arduino IDE → Library Manager**:
- `OneWire` (Paul Stoffregen)
- `DallasTemperature` (Miles Burton)
- `DHT sensor library` + `Adafruit Unified Sensor` (Adafruit)
- `ArduinoJson` (Benoit Blanchon)
- Built-in ESP32 `<time.h>` (`configTime` SNTP — no external NTP library needed)

Board package: **esp32** by Espressif Systems (`ESP32 Dev Module`).

## Production HTTPS Configuration (`firmware/esp32_firmware.ino`)

1. Open `firmware/esp32_firmware.ino`.
2. Update your Wi-Fi credentials:
   ```cpp
   const char* WIFI_SSID = "YOUR_WIFI_SSID";
   const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
   ```
3. Update `SERVER_URL` with your deployed Vercel domain:
   ```cpp
   const char* SERVER_URL = "https://YOUR-VERCEL-DOMAIN.vercel.app/api/readings";
   ```
4. Set `DEVICE_ID` (e.g. `"node-03"`).
   Set `DEVICE_KEY` locally to match the server's `ESP32_DEVICE_KEY` environment variable. Never commit a real key.
5. Flash to the ESP32 and open Serial Monitor at `115200` baud.

## TLS Security & Offline Resilience

- Uses `WiFiClientSecure` with `setCACert(ROOT_CA_CERT)` (ISRG Root X1) for full TLS certificate verification. `setInsecure()` is never used.
- NTP synchronizes UTC Unix timestamps on boot and every hour (`timeClient` offset `0`).
- Sequence numbers (`seq`) are persisted to NVS flash via `Preferences` so resets never duplicate or drop sequence tracking.
- If Wi-Fi drops, up to 50 readings are queued in the ring buffer and flushed as a batch (`buffered: true`) upon reconnection.
