# Dynamic Island Desktop

Плавающий Windows-оверлей на Electron + React + TypeScript с native Windows providers. Рабочая ветка создаёт NSIS-установщик через Windows CI; опубликованный GitHub Release автоматически получает `.exe`, `latest.yml` и blockmap для встроенного обновления.

## Что работает

- Прозрачный always-on-top остров, не принимающий фокус; click-through вне капсулы; tray и `Ctrl+Alt+T`.
- Системный медиаплеер Windows через `GlobalSystemMediaTransportControlsSessionManager`: трек/исполнитель/альбом, позиция, Play/Pause/Next/Previous. Нет активной системной сессии — отображается явное пустое состояние.
- Игровой экран: CPU, RAM, GPU (если Windows предоставляет GPU Engine performance counters), ping и FPS активного окна через включённый в поставку PresentMon 2.6.1. FPS недоступен, когда не найден foreground game/present stream; отсутствующие счётчики показываются прочерком.
- Снег и мерцающая гирлянда с CSS-анимацией, компактное оформление и настраиваемая геометрия, темы, акцент и сохранение настроек.
- Кнопка «Проверить» в настройках приложения: проверяет публичный GitHub Release, загружает обновление и предлагает перезапуск для установки. Загрузчик берёт релизные метаданные; пользователю не нужно вручную скачивать инсталлятор из репозитория.
- Пользовательская иконка EXE и трея. PresentMon распространяется с приложением по MIT-лицензии; текст лицензии в `third_party/PresentMon-LICENSE.txt`.

## Windows build / installer

На Windows 10/11 установите Node.js 22 и .NET 8 SDK, затем выполните:

```powershell
npm ci
Invoke-WebRequest https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe -OutFile assets/PresentMon.exe
npm run dist:win
```

NSIS setup появится в `release/Dynamic-Island-Setup-0.2.1.exe`. На Windows CI эти шаги выполняются workflow `.github/workflows/windows-installer.yml`. На push/PR он прикладывает установщик как Actions artifact на 14 дней; опубликованный релиз автоматически получает installer и файлы автообновления.

## Запуск UI / desktop dev

```bash
npm ci
npm run dev
```

Для desktop dev системный provider должен быть предварительно собран (`npm run build:provider`) и PresentMon положен в `assets/PresentMon.exe`. Без Windows native provider UI и сборка браузерного превью работают с явными unavailable/fallback-состояниями.

## Структура

```text
electron/                         Electron main process, auto-updater, secure preload/IPC
providers/WindowsMediaProvider/  Windows Runtime GSMTC + системные метрики
src/ui/                           React UI и темы/анимации
assets/                           app icon и локально скачиваемый PresentMon
.github/workflows/                Windows NSIS build/release pipeline
```

## Оптимизация и дальнейший выбор платформы

В текущей Electron-ветке удалена загрузка Google Fonts, часы перерисовываются раз в минуту, а GPU/WMI и ping-метрики запускаются только в игровом режиме (GPU-опрос раз в 2 секунды, ping раз в 10 секунд). Это снижает лишнюю idle-активность, но не устраняет базовую память Chromium/Electron.

Для заметного снижения RAM и размера установщика рекомендуется сохранить React/Vite renderer и сделать отдельный Tauri 2 + Rust прототип вместо Electron. Такой переход уберёт встроенный Chromium и отдельный self-contained .NET provider; UI и стили можно переиспользовать, а IPC/updater/providers придётся портировать. WebView2 станет системной зависимостью Windows, а обновления потребуют подписи Tauri updater bundle. Перед полной миграцией нужно сравнить idle RAM, RAM в игре, размер installer и cold-start на одной и той же Windows-машине. Rust-only GUI возможен, но потребует переписать React/CSS и даст больший риск/объём работ.

## Ограничения

Оверлей работает поверх оконных и borderless-fullscreen приложений; exclusive fullscreen может перекрывать обычные desktop overlays. GPU-usage зависит от доступных драйверу Windows performance counters. FPS для защищённых игр/некоторых anti-cheat режимов может быть недоступен из PresentMon без необходимых прав; в этом случае FPS остаётся «—». Current MVP не содержит поставщика перевода и системного захвата уведомлений/звонков; эти отдельные providers требуют конфигурации приватности и источника данных. Буфер обмена и выделенный текст не читаются автоматически.
