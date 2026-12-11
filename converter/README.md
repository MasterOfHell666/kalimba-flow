# Kalimba Flow — конвертер MIDI → табулатура

Требования: [../CONVERTER.md](../CONVERTER.md). Формат песни: [../shared/SONG_FORMAT.md](../shared/SONG_FORMAT.md).

## Установка (один раз)

```powershell
cd C:\Users\Photomechanics\Desktop\Kalimba\src\converter
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

## Запуск

```powershell
.venv\Scripts\python -m kalimba_flow.desktop
```

Откроется окно приложения. В нём открываются MIDI-файлы и готовые табулатуры `.kalimba.json`. Режим без окна (интерфейс в браузере по адресу http://127.0.0.1:8765):

```powershell
.venv\Scripts\python -m kalimba_flow.desktop --serve
```

Перезапуск в этом режиме после правок кода: `restart.cmd` останавливает сервер, уже занявший порт, и запускает новый на http://localhost:8770 (другой порт: `restart.cmd 8771`).

## Прочее

- Тесты: `.venv\Scripts\python -m pytest`
- Проверка файла песни: `.venv\Scripts\python -m kalimba_flow.validate файл.kalimba.json`
- Демо-MIDI: `samples\ode_to_joy.mid` (пересоздаётся `samples\make_demo.py`)

## Устройство

- `kalimba_flow/core` — ядро: чтение MIDI, конвертация, табулатура, файл песни. Без состояния и тяжёлых зависимостей, чтобы потом работать на слабом сервере.
- `kalimba_flow/api.py` — HTTP API (FastAPI) поверх ядра.
- `kalimba_flow/web` — интерфейс; звук синтезируется в браузере (Web Audio).
- `kalimba_flow/desktop.py` — окно Windows (pywebview) с локальным сервером.
- `../shared` — калимбы и строи, формат песни: общие с Android-приложением.
