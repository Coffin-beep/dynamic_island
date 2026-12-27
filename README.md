# Dynamic Island Desktop

Плавающий Windows-оверлей на Electron + React + TypeScript с native Windows providers. Рабочая ветка создаёт NSIS-установщик через Windows CI; опубликованный GitHub Release автоматически получает `.exe`, `latest.yml` и blockmap для встроенного обновления.

## Что работает

- Прозрачный always-on-top остров, не принимающий фокус в обычном режиме; поля ввода временно включают клавиатурный фокус, а click-through вне реальной скруглённой области капсулы и для игрового мини-HUD не дают оверлею перехватывать управление. Hover получает короткую тематическую подсветку; анимация учитывает `prefers-reduced-motion`. При активном браузере остров чуть смещается вниз, освобождая вкладки; режим настраивается.
- Системный медиаплеер Windows через `GlobalSystemMediaTransportControlsSessionManager`: трек/исполнитель/альбом, позиция, Play/Pause/Next/Previous. В браузерах музыкальная сессия может распознаваться по названию трека даже без исполнителя или альбома; YouTube, VK Video, видеоплатформы и длинные видео/фильмы отсекаются по источнику и метаданным. Громкость регулируется напрямую через Windows Core Audio.
- Игровой экран: CPU, RAM, GPU (если Windows предоставляет GPU Engine performance counters), ping и FPS активного окна через включённый в поставку PresentMon 2.6.1. Компактный мини-HUD закрепляется в углу, показывает FPS/CPU/GPU либо часы и имеет кнопку возврата к обычному острову.
- Сезонная тема с мягкими снежинками, гирляндой и спокойными зимними оттенками; анимации учитывают `prefers-reduced-motion`.
- Цитаты показываются только в обзоре приложения. Если нет таймера или медиасессии, компактный остров отображает только время.
- Быстрый перевод выделенного текста по `Ctrl+Alt+T` или ручного ввода на русский; перевод выполняет Google Translate после явного действия пользователя.
- Напоминания с произвольным текстом и сроком от 1 минуты до 7 дней. Они сохраняются на диске, показывают системное уведомление, поддерживают «Готово» и отсрочку на 5 минут.
- Цитаты периодически сменяют idle-статус; таймеры и активное воспроизведение имеют приоритет. В свёрнутом состоянии прозрачное окно уменьшается до размера капсулы, а idle-метрики больше не гоняют пустые IPC-обновления.
- Кнопка автозапуска в настройках поведения: включает/отключает запуск приложения при входе в Windows (в установленной версии). Кнопка «Проверить» в настройках приложения: проверяет публичный GitHub Release, загружает обновление и предлагает перезапуск для установки.
- Пользовательская иконка EXE и трея. PresentMon распространяется с приложением по MIT-лицензии; текст лицензии в `third_party/PresentMon-LICENSE.txt`.

## Windows build / installer

На Windows 10/11 установите Node.js 22 и .NET 8 SDK, затем выполните:

```powershell
npm ci
Invoke-WebRequest https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe -OutFile assets/PresentMon.exe
npm run dist:win
```

NSIS setup появится в `release/Dynamic-Island-Setup-0.3.19.exe`. На Windows CI эти шаги выполняются workflow `.github/workflows/windows-installer.yml`. На push/PR он прикладывает установщик как Actions artifact на 14 дней; опубликованный релиз автоматически получает установщик и updater-метаданные.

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

Оверлей работает поверх оконных и borderless-fullscreen приложений; exclusive fullscreen может перекрывать обычные desktop overlays. GPU-usage зависит от доступных драйверу Windows performance counters. FPS для защищённых игр/некоторых anti-cheat режимов может быть недоступен из PresentMon без необходимых прав; в этом случае FPS остаётся «—». Напоминания — локальные напоминания приложения, а не зеркало уведомлений Windows. Для перевода нужно интернет-соединение; выбранный текст явно отправляется сервису Google Translate. Горячая клавиша временно использует системный Ctrl+C и восстанавливает прежнее текстовое содержимое буфера обмена после чтения выделения.
