import { create } from 'zustand';

export type Lang = 'ru' | 'en' | 'tt';

const LANG_KEY = 'fs_lang_v1';

const DICT = {
  ru: {
    tabLibrary: 'Аудиотека',
    tabWave: 'Моя волна',
    tabSearch: 'Поиск',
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
    howToHomeBody: 'Safari → «Поделиться» → «На экран «Домой»».',
    howToUseTitle: 'Как добавлять треки',
    howToUseBody: 'Отправляйте треки боту @FartSounds1_bot через @DeezerMusicBot.',
    companyTitle: 'Snus, inc',
    companyTagline: 'Чудо татарских технологий',
    companyDesc: 'Сделано гребнями для вафлей',
    filterAll: 'Все',
    filterRecent: 'Недавние',
    searchInLibrary: 'Поиск в аудиотеке',
    searchPlaceholder: 'Что хочешь послушать?',
    likedWord: 'любимых',
  },
  en: {
    tabLibrary: 'Library',
    tabWave: 'My Wave',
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
    howToHomeBody: 'Safari → Share → Add to Home Screen.',
    howToUseTitle: 'How to add tracks',
    howToUseBody: 'Send tracks to @FartSounds1_bot via @DeezerMusicBot.',
    companyTitle: 'Snus, inc',
    companyTagline: 'A marvel of Tatar technology',
    companyDesc: 'Made by waffle combs',
    filterAll: 'All',
    filterRecent: 'Recent',
    searchInLibrary: 'Search in library',
    searchPlaceholder: 'What do you want to listen to?',
    likedWord: 'liked',
  },
  tt: {
    tabLibrary: 'Аудиотека',
    tabWave: 'Минем дулкын',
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
    howToHomeBody: 'Safari → «Уртаклашу» → «Баш экранга».',
    howToUseTitle: 'Треклар ничек өстәргә',
    howToUseBody: 'Трекларны @FartSounds1_bot ботына @DeezerMusicBot аша җибәрегез.',
    companyTitle: 'Snus, inc',
    companyTagline: 'Татар технологияләре могҗизасы',
    companyDesc: 'Вафли тараклары белән ясалган',
    filterAll: 'Барысы',
    filterRecent: 'Соңгылар',
    searchInLibrary: 'Аудиотекадан эзләү',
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
