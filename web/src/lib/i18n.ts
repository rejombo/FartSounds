import { create } from 'zustand';

export type Lang = 'ru' | 'en' | 'tt';

const LANG_KEY = 'fs_lang_v1';

const DICT = {
  ru: {
    tabLibrary: 'Медиатека',
    tabSearch: 'Поиск (для Вани)',
    tabProfile: 'Профиль',
    liked: 'Любимые',
    playlists: 'Плейлисты',
    noPlaylists: 'Плейлистов пока нет',
    noPlaylistsHint: 'Собирайте любимые треки в подборки для быстрого доступа.',
    createPlaylist: 'Создать плейлист',
    create: 'Создать',
    cancel: 'Отмена',
    playlistPlaceholder: 'Название плейлиста',
    recentlyPlayed: 'Недавно слушали',
    noRecent: 'Здесь появятся треки, которые вы включали последними.',
    settings: 'Настройки',
    about: 'О приложении',
    back: 'Назад',
    telegramTitle: 'Telegram-хранилище',
    tgConnected: 'Подключён',
    tgUnlinkedHint: 'Треки будут приходить в ЛС',
    tgNotConfigured: 'Бот не настроен на сервере',
    link: 'Привязать',
    unlink: 'Отвязать',
    offlineTitle: 'Офлайн на устройстве',
    clear: 'Очистить',
    language: 'Язык интерфейса',
    logout: 'Выйти из аккаунта',
    shareCopied: 'Логин и ссылка скопированы',
    shareText: (username: string, url: string) =>
      `Мой профиль в FartSounds: ${username}\n${url}`,
    howToHomeTitle: 'Добавить на экран «Домой»',
    howToHomeBody:
      'Откройте FartSounds в Safari на iPhone, нажмите кнопку «Поделиться» внизу экрана и выберите «На экран «Домой»». Приложение будет запускаться на весь экран без рамок браузера.',
    howToUseTitle: 'Как добавлять треки',
    howToUseBody:
      'В Telegram отправьте любой аудиофайл боту @FartSounds1_bot — можно просто найти трек через инлайн-бота Deezer Music и переслать/отправить результат нашему боту. Трек автоматически сохранится и появится в медиатеке.',
    companyTitle: 'Snus, inc',
    companyTagline: 'Чудо татарских технологий',
    companyDesc:
      'Приватный музыкальный сервис, собранный на коленке с душой и чак-чаком.',
    filterAll: 'Все',
    filterRecent: 'Недавние',
    searchInLibrary: 'Поиск в медиатеке',
    searchPlaceholder: 'Что хочешь послушать?',
    likedWord: 'любимых',
  },
  en: {
    tabLibrary: 'Library',
    tabSearch: 'Search',
    tabProfile: 'Profile',
    liked: 'Liked',
    playlists: 'Playlists',
    noPlaylists: 'No playlists yet',
    noPlaylistsHint: 'Collect your favorite tracks into playlists for quick access.',
    createPlaylist: 'Create playlist',
    create: 'Create',
    cancel: 'Cancel',
    playlistPlaceholder: 'Playlist name',
    recentlyPlayed: 'Recently played',
    noRecent: 'Tracks you play will appear here.',
    settings: 'Settings',
    about: 'About',
    back: 'Back',
    telegramTitle: 'Telegram storage',
    tgConnected: 'Connected',
    tgUnlinkedHint: 'Tracks will be delivered to DM',
    tgNotConfigured: 'Bot is not configured on server',
    link: 'Connect',
    unlink: 'Disconnect',
    offlineTitle: 'Offline on device',
    clear: 'Clear',
    language: 'Interface language',
    logout: 'Log out',
    shareCopied: 'Username and link copied',
    shareText: (username: string, url: string) =>
      `My FartSounds profile: ${username}\n${url}`,
    howToHomeTitle: 'Add to Home Screen',
    howToHomeBody:
      'Open FartSounds in Safari on iPhone, tap the Share button at the bottom, and choose "Add to Home Screen" to launch it full screen like a native app.',
    howToUseTitle: 'How to add tracks',
    howToUseBody:
      'Send any audio file to @FartSounds1_bot in Telegram — you can use the Deezer Music inline bot to find a track and send it straight to our bot. It appears in your library automatically.',
    companyTitle: 'Snus, inc',
    companyTagline: 'A marvel of Tatar technology',
    companyDesc:
      'A private music service crafted with soul and chak-chak.',
    filterAll: 'All',
    filterRecent: 'Recent',
    searchInLibrary: 'Search in library',
    searchPlaceholder: 'What do you want to listen to?',
    likedWord: 'liked',
  },
  tt: {
    tabLibrary: 'Медиатека',
    tabSearch: 'Эзләү',
    tabProfile: 'Профиль',
    liked: 'Ошаганнар',
    playlists: 'Плейлистлар',
    noPlaylists: 'Әле плейлистлар юк',
    noPlaylistsHint: 'Яраткан трекларыгызны тиз табу өчен плейлистларга туплагыз.',
    createPlaylist: 'Плейлист ясау',
    create: 'Ясау',
    cancel: 'Баш тарту',
    playlistPlaceholder: 'Плейлист исеме',
    recentlyPlayed: 'Күптән түгел тыңланган',
    noRecent: 'Соңгы тыңланган треклар монда күренәчәк.',
    settings: 'Көйләүләр',
    about: 'Кушымта турында',
    back: 'Артка',
    telegramTitle: 'Telegram-саклагыч',
    tgConnected: 'Тоташтырылган',
    tgUnlinkedHint: 'Треклар шәхси хәбәрләргә киләчәк',
    tgNotConfigured: 'Бот серверда көйләнмәгән',
    link: 'Тоташтыру',
    unlink: 'Өзү',
    offlineTitle: 'Җайланмада офлайн',
    clear: 'Чистарту',
    language: 'Интерфейс теле',
    logout: 'Аккаунттан чыгу',
    shareCopied: 'Логин һәм сылтама күчерелде',
    shareText: (username: string, url: string) =>
      `Минем FartSounds профилем: ${username}\n${url}`,
    howToHomeTitle: 'Баш экранга өстәү',
    howToHomeBody:
      'iPhone’да Safari аша FartSounds ачыгыз, астагы «Уртаклашу» төймәсенә басыгыз һәм «Баш экранга» дигәнне сайлагыз. Кушымта тулы экранда ачылачак.',
    howToUseTitle: 'Треклар ничек өстәргә',
    howToUseBody:
      'Telegram’да @FartSounds1_bot ботына аудиофайл җибәрегез — Deezer Music инлайн-боты аша трек табып, туры безнең ботка җибәрергә була. Ул автоматик рәвештә медиатекада барлыкка киләчәк.',
    companyTitle: 'Snus, inc',
    companyTagline: 'Татар технологияләре могҗизасы',
    companyDesc:
      'Күңел һәм чәк-чәк белән ясалган шәхси музыкаль сервис.',
    filterAll: 'Барысы',
    filterRecent: 'Соңгылар',
    searchInLibrary: 'Медиатекадан эзләү',
    searchPlaceholder: 'Нәрсә тыңлыйсың килә?',
    likedWord: 'ошаган',
  },
} as const;

export type Translations = (typeof DICT)[Lang];

function loadLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ru' || saved === 'en' || saved === 'tt') return saved;
  } catch {
    // ignore
  }
  return 'ru';
}

interface I18nState {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

export const useI18nStore = create<I18nState>((set) => ({
  lang: loadLang(),
  setLang: (lang) => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore
    }
    set({ lang });
  },
}));

export function useT() {
  const lang = useI18nStore((s) => s.lang);
  const setLang = useI18nStore((s) => s.setLang);
  return { t: DICT[lang], lang, setLang };
}
