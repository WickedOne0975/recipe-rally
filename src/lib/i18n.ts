// Recipe Rally UI translation (Phase F, Dec 19, 2026 — tester suggestion).
//
// The app chrome (nav, buttons, headings, auth, planner/shopping/blog/
// profile labels, empty states) is translated from this dictionary.
// Recipe and blog CONTENT stays in its original language until the cook
// taps Translate on that page (server-side, see api/translate.ts).
// Any string missing here falls back to English, so new UI never breaks.
//
// Dictionary rows: [English, es, pt, fr, de, it, ar, hi, zh, ja, ko, ru, tl]
// matching LANG_ORDER below. Translations are hand-checked machine
// translations; food terms were kept plain and common.

import { useSyncExternalStore } from "react";

export type Lang =
  | "en" | "es" | "pt" | "fr" | "de" | "it" | "ar"
  | "hi" | "zh" | "ja" | "ko" | "ru" | "tl";

export const LANGUAGES: { code: Lang; native: string; english: string; rtl?: boolean }[] = [
  { code: "en", native: "English", english: "English" },
  { code: "es", native: "Español", english: "Spanish" },
  { code: "pt", native: "Português", english: "Portuguese" },
  { code: "fr", native: "Français", english: "French" },
  { code: "de", native: "Deutsch", english: "German" },
  { code: "it", native: "Italiano", english: "Italian" },
  { code: "ar", native: "العربية", english: "Arabic", rtl: true },
  { code: "hi", native: "हिन्दी", english: "Hindi" },
  { code: "zh", native: "中文（简体）", english: "Chinese (Simplified)" },
  { code: "ja", native: "日本語", english: "Japanese" },
  { code: "ko", native: "한국어", english: "Korean" },
  { code: "ru", native: "Русский", english: "Russian" },
  { code: "tl", native: "Tagalog", english: "Tagalog" },
];

const LANG_ORDER: Lang[] = ["en", "es", "pt", "fr", "de", "it", "ar", "hi", "zh", "ja", "ko", "ru", "tl"];

export function isLang(value: string | null | undefined): value is Lang {
  return !!value && (LANG_ORDER as string[]).includes(value);
}

export function isRtl(lang: Lang): boolean {
  return lang === "ar";
}

// prettier-ignore
const ROWS: string[][] = [
  // ---- chrome / nav ----
  ["Home", "Inicio", "Início", "Accueil", "Start", "Home", "الرئيسية", "होम", "首页", "ホーム", "홈", "Главная", "Home"],
  ["Recipes", "Recetas", "Receitas", "Recettes", "Rezepte", "Ricette", "الوصفات", "रेसिपी", "食谱", "レシピ", "레시피", "Рецепты", "Mga recipe"],
  ["Blog", "Blog", "Blog", "Blog", "Blog", "Blog", "المدونة", "ब्लॉग", "博客", "ブログ", "블로그", "Блог", "Blog"],
  ["Community", "Comunidad", "Comunidade", "Communauté", "Community", "Comunità", "المجتمع", "समुदाय", "社区", "コミュニティ", "커뮤니티", "Сообщество", "Komunidad"],
  ["Groups", "Grupos", "Grupos", "Groupes", "Gruppen", "Gruppi", "المجموعات", "समूह", "群组", "グループ", "그룹", "Группы", "Mga grupo"],
  ["Planner", "Planificador", "Planejador", "Planning", "Planer", "Pianificatore", "المخطط", "प्लानर", "计划", "プランナー", "플래너", "Планировщик", "Planner"],
  ["Shopping", "Compras", "Compras", "Courses", "Einkauf", "Spesa", "التسوق", "खरीदारी", "购物", "買い物", "장보기", "Покупки", "Pamimili"],
  ["Profile", "Perfil", "Perfil", "Profil", "Profil", "Profilo", "الملف الشخصي", "प्रोफ़ाइल", "个人资料", "プロフィール", "프로필", "Профиль", "Profile"],
  ["Meal planner", "Planificador de comidas", "Planejador de refeições", "Planning de repas", "Essensplaner", "Pianificatore pasti", "مخطط الوجبات", "भोजन प्लानर", "膳食计划", "献立プランナー", "식단 플래너", "Планировщик меню", "Meal planner"],
  ["Shopping list", "Lista de compras", "Lista de compras", "Liste de courses", "Einkaufsliste", "Lista della spesa", "قائمة التسوق", "खरीदारी सूची", "购物清单", "買い物リスト", "장보기 목록", "Список покупок", "Listahan ng bibilhin"],
  ["Sign in", "Iniciar sesión", "Entrar", "Se connecter", "Anmelden", "Accedi", "تسجيل الدخول", "साइन इन करें", "登录", "ログイン", "로그인", "Войти", "Mag-sign in"],
  ["Join free", "Únete gratis", "Junte-se grátis", "Inscription gratuite", "Kostenlos beitreten", "Iscriviti gratis", "انضم مجانًا", "मुफ़्त जुड़ें", "免费加入", "無料で参加", "무료 가입", "Присоединиться бесплатно", "Sumali nang libre"],
  ["Sign out", "Cerrar sesión", "Sair", "Se déconnecter", "Abmelden", "Esci", "تسجيل الخروج", "साइन आउट", "退出登录", "ログアウト", "로그아웃", "Выйти", "Mag-sign out"],
  ["My profile", "Mi perfil", "Meu perfil", "Mon profil", "Mein Profil", "Il mio profilo", "ملفي الشخصي", "मेरी प्रोफ़ाइल", "我的资料", "マイプロフィール", "내 프로필", "Мой профиль", "Aking profile"],
  ["Add a recipe", "Añadir una receta", "Adicionar uma receita", "Ajouter une recette", "Rezept hinzufügen", "Aggiungi una ricetta", "أضف وصفة", "रेसिपी जोड़ें", "添加食谱", "レシピを追加", "레시피 추가", "Добавить рецепт", "Magdagdag ng recipe"],
  ["Write a blog post", "Escribir en el blog", "Escrever no blog", "Écrire un article", "Blogbeitrag schreiben", "Scrivi un articolo", "اكتب مقالًا", "ब्लॉग पोस्ट लिखें", "写博客", "ブログを書く", "블로그 글쓰기", "Написать в блог", "Magsulat sa blog"],
  ["Testers", "Probadores", "Testadores", "Testeurs", "Tester", "Tester", "المختبرون", "परीक्षक", "测试者", "テスター", "테스터", "Тестировщики", "Mga tester"],
  ["Language", "Idioma", "Idioma", "Langue", "Sprache", "Lingua", "اللغة", "भाषा", "语言", "言語", "언어", "Язык", "Wika"],
  ["Quick links", "Enlaces rápidos", "Links rápidos", "Liens rapides", "Schnelllinks", "Link rapidi", "روابط سريعة", "त्वरित लिंक", "快速链接", "クイックリンク", "빠른 링크", "Быстрые ссылки", "Mabilis na link"],
  ["Follow the Rally", "Sigue al Rally", "Siga o Rally", "Suivez le Rally", "Folge dem Rally", "Segui il Rally", "تابع الرالي", "रैली को फॉलो करें", "关注 Rally", "Rallyをフォロー", "Rally 팔로우", "Следите за Rally", "I-follow ang Rally"],
  ["Privacy policy", "Política de privacidad", "Política de privacidade", "Politique de confidentialité", "Datenschutz", "Privacy", "سياسة الخصوصية", "गोपनीयता नीति", "隐私政策", "プライバシーポリシー", "개인정보 처리방침", "Политика конфиденциальности", "Patakaran sa privacy"],
  ["Cook · Share · Rally", "Cocina · Comparte · Rally", "Cozinhe · Compartilhe · Rally", "Cuisinez · Partagez · Rally", "Kochen · Teilen · Rally", "Cucina · Condividi · Rally", "اطبخ · شارك · رالي", "पकाएँ · साझा करें · रैली", "烹饪 · 分享 · Rally", "作る · 分かち合う · Rally", "요리 · 공유 · Rally", "Готовь · Делись · Rally", "Magluto · Magbahagi · Rally"],
  // ---- home / discover ----
  ["The social kitchen for home cooks", "La cocina social para cocineros caseros", "A cozinha social para cozinheiros caseiros", "La cuisine sociale des cuisiniers maison", "Die soziale Küche für Hobbyköche", "La cucina sociale per cuochi di casa", "المطبخ الاجتماعي لطهاة المنزل", "घरेलू रसोइयों के लिए सामाजिक रसोई", "家庭厨师的社交厨房", "家庭料理人のソーシャルキッチン", "홈쿡을 위한 소셜 키친", "Социальная кухня для домашних поваров", "Ang social na kusina para sa home cooks"],
  ["Search recipes, ingredients, cuisines…", "Busca recetas, ingredientes, cocinas…", "Busque receitas, ingredientes, cozinhas…", "Rechercher recettes, ingrédients, cuisines…", "Rezepte, Zutaten, Küchen suchen…", "Cerca ricette, ingredienti, cucine…", "ابحث عن وصفات ومكونات ومطابخ…", "रेसिपी, सामग्री, व्यंजन खोजें…", "搜索食谱、食材、菜系…", "レシピ・材料・料理を検索…", "레시피, 재료, 요리 검색…", "Поиск рецептов, ингредиентов, кухонь…", "Maghanap ng recipe, sangkap, lutuin…"],
  ["Search", "Buscar", "Buscar", "Rechercher", "Suchen", "Cerca", "بحث", "खोजें", "搜索", "検索", "검색", "Найти", "Maghanap"],
  ["Cooks", "Cocineros", "Cozinheiros", "Cuisiniers", "Köche", "Cuochi", "الطهاة", "रसोइए", "厨师", "料理人", "요리사", "Повара", "Mga cook"],
  ["Categories", "Categorías", "Categorias", "Catégories", "Kategorien", "Categorie", "الفئات", "श्रेणियाँ", "分类", "カテゴリ", "카테고리", "Категории", "Mga kategorya"],
  ["Loading the kitchen…", "Cargando la cocina…", "Carregando a cozinha…", "Chargement de la cuisine…", "Küche wird geladen…", "Caricamento cucina…", "جارٍ تحميل المطبخ…", "रसोई लोड हो रही है…", "厨房加载中…", "キッチンを読み込み中…", "키친 불러오는 중…", "Загрузка кухни…", "Nilo-load ang kusina…"],
  ["Couldn't load recipes. Pull to retry.", "No se pudieron cargar las recetas. Inténtalo de nuevo.", "Não foi possível carregar as receitas. Tente de novo.", "Impossible de charger les recettes. Réessayez.", "Rezepte konnten nicht geladen werden. Erneut versuchen.", "Impossibile caricare le ricette. Riprova.", "تعذر تحميل الوصفات. حاول مجددًا.", "रेसिपी लोड नहीं हुईं। फिर कोशिश करें।", "无法加载食谱，请重试。", "レシピを読み込めませんでした。再試行してください。", "레시피를 불러오지 못했습니다. 다시 시도하세요.", "Не удалось загрузить рецепты. Попробуйте ещё раз.", "Hindi ma-load ang mga recipe. Subukan ulit."],
  ["Hand-picked from the cookbook", "Seleccionadas del recetario", "Selecionadas do livro de receitas", "Sélectionnées du livre de recettes", "Handverlesen aus dem Kochbuch", "Selezionate dal ricettario", "مختارة من كتاب الطبخ", "कुकबुक से चुनी हुई", "从食谱书精选", "レシピ本から厳選", "요리책에서 엄선", "Отобрано из кулинарной книги", "Pinili mula sa cookbook"],
  ["Featured recipes", "Recetas destacadas", "Receitas em destaque", "Recettes en vedette", "Empfohlene Rezepte", "Ricette in evidenza", "وصفات مميزة", "चुनिंदा रेसिपी", "精选食谱", "おすすめレシピ", "추천 레시피", "Избранные рецепты", "Tampok na mga recipe"],
  ["Cooks to follow", "Cocineros para seguir", "Cozinheiros para seguir", "Cuisiniers à suivre", "Köche zum Folgen", "Cuochi da seguire", "طهاة للمتابعة", "फॉलो करने योग्य रसोइए", "值得关注的厨师", "フォローしたい料理人", "팔로우할 요리사", "Повара, за которыми стоит следить", "Mga cook na i-follow"],
  ["Featured chefs", "Chefs destacados", "Chefs em destaque", "Chefs en vedette", "Empfohlene Köche", "Chef in evidenza", "طهاة مميزون", "चुनिंदा शेफ़", "精选厨师", "注目のシェフ", "추천 셰프", "Избранные повара", "Tampok na mga chef"],
  ["Fresh from the community", "Recién salido de la comunidad", "Novidades da comunidade", "Fraîchement de la communauté", "Frisch aus der Community", "Novità dalla comunità", "جديد من المجتمع", "समुदाय से ताज़ा", "来自社区的新鲜内容", "コミュニティの新着", "커뮤니티 새 소식", "Свежее от сообщества", "Bago mula sa komunidad"],
  ["Latest recipes", "Últimas recetas", "Receitas recentes", "Dernières recettes", "Neueste Rezepte", "Ultime ricette", "أحدث الوصفات", "नवीनतम रेसिपी", "最新食谱", "最新のレシピ", "최신 레시피", "Новейшие рецепты", "Pinakabagong mga recipe"],
  ["Stories from the kitchen", "Historias de la cocina", "Histórias da cozinha", "Histoires de cuisine", "Geschichten aus der Küche", "Storie dalla cucina", "قصص من المطبخ", "रसोई की कहानियाँ", "厨房故事", "キッチンの物語", "주방 이야기", "Истории с кухни", "Mga kuwento mula sa kusina"],
  ["From the blog", "Del blog", "Do blog", "Du blog", "Aus dem Blog", "Dal blog", "من المدونة", "ब्लॉग से", "来自博客", "ブログから", "블로그에서", "Из блога", "Mula sa blog"],
  ["Join the Rally", "Únete al Rally", "Junte-se ao Rally", "Rejoignez le Rally", "Mach beim Rally mit", "Unisciti al Rally", "انضم إلى الرالي", "रैली से जुड़ें", "加入 Rally", "Rallyに参加", "Rally에 참여하기", "Присоединяйтесь к Rally", "Sumali sa Rally"],
  ["Browse recipes", "Ver recetas", "Ver receitas", "Parcourir les recettes", "Rezepte ansehen", "Sfoglia le ricette", "تصفح الوصفات", "रेसिपी देखें", "浏览食谱", "レシピを見る", "레시피 둘러보기", "Смотреть рецепты", "Tingnan ang mga recipe"],
  ["Filter & sort", "Filtrar y ordenar", "Filtrar e ordenar", "Filtrer et trier", "Filtern & sortieren", "Filtra e ordina", "تصفية وترتيب", "फ़िल्टर और क्रम", "筛选与排序", "絞り込みと並び替え", "필터 및 정렬", "Фильтр и сортировка", "I-filter at i-sort"],
  ["Sort by", "Ordenar por", "Ordenar por", "Trier par", "Sortieren nach", "Ordina per", "ترتيب حسب", "क्रमबद्ध करें", "排序方式", "並び替え", "정렬 기준", "Сортировка", "I-sort ayon sa"],
  ["Best rated", "Mejor valoradas", "Melhor avaliadas", "Mieux notées", "Am besten bewertet", "Più votate", "الأعلى تقييمًا", "सर्वोत्तम रेटिंग", "评分最高", "評価順", "평점순", "По рейтингу", "Pinakamataas ang rating"],
  ["Newest", "Más nuevas", "Mais recentes", "Plus récentes", "Neueste", "Più recenti", "الأحدث", "नवीनतम", "最新", "新着順", "최신순", "Сначала новые", "Pinakabago"],
  ["Quickest", "Más rápidas", "Mais rápidas", "Plus rapides", "Am schnellsten", "Più veloci", "الأسرع", "सबसे तेज़", "最快", "短時間順", "빠른 순", "Самые быстрые", "Pinakamabilis"],
  ["Cuisine", "Cocina", "Cozinha", "Cuisine", "Küche", "Cucina", "المطبخ", "व्यंजन", "菜系", "料理ジャンル", "요리 종류", "Кухня", "Lutuin"],
  ["All", "Todo", "Tudo", "Tout", "Alle", "Tutto", "الكل", "सभी", "全部", "すべて", "전체", "Все", "Lahat"],
  ["Max time", "Tiempo máximo", "Tempo máximo", "Temps max", "Max. Zeit", "Tempo max", "الوقت الأقصى", "अधिकतम समय", "最长时间", "最大時間", "최대 시간", "Макс. время", "Pinakamataas na oras"],
  ["Any time", "Cualquier tiempo", "Qualquer tempo", "N'importe quel temps", "Beliebig", "Qualsiasi tempo", "أي وقت", "कोई भी समय", "不限时间", "時間指定なし", "시간 무관", "Любое время", "Anumang oras"],
  ["Diet", "Dieta", "Dieta", "Régime", "Ernährung", "Dieta", "النظام الغذائي", "आहार", "饮食", "食事制限", "식이", "Диета", "Diyeta"],
  ["Must include ingredient", "Debe incluir el ingrediente", "Deve incluir o ingrediente", "Doit inclure l'ingrédient", "Muss Zutat enthalten", "Deve includere l'ingrediente", "يجب أن يشمل المكون", "सामग्री शामिल हो", "必须包含食材", "含む材料", "포함할 재료", "Обязательный ингредиент", "Dapat may sangkap"],
  ["Leave out ingredient", "Excluir ingrediente", "Excluir ingrediente", "Exclure l'ingrédient", "Zutat ausschließen", "Escludi ingrediente", "استبعاد مكون", "सामग्री हटाएँ", "排除食材", "除く材料", "제외할 재료", "Исключить ингредиент", "Alisin ang sangkap"],
  ["Category", "Categoría", "Categoria", "Catégorie", "Kategorie", "Categoria", "الفئة", "श्रेणी", "类别", "カテゴリ", "카테고리", "Категория", "Kategorya"],
  ["Loading recipes…", "Cargando recetas…", "Carregando receitas…", "Chargement des recettes…", "Rezepte werden geladen…", "Caricamento ricette…", "جارٍ تحميل الوصفات…", "रेसिपी लोड हो रही हैं…", "食谱加载中…", "レシピを読み込み中…", "레시피 불러오는 중…", "Загрузка рецептов…", "Nilo-load ang mga recipe…"],
  // ---- recipe detail ----
  ["Loading recipe…", "Cargando receta…", "Carregando receita…", "Chargement de la recette…", "Rezept wird geladen…", "Caricamento ricetta…", "جارٍ تحميل الوصفة…", "रेसिपी लोड हो रही है…", "食谱加载中…", "レシピを読み込み中…", "레시피 불러오는 중…", "Загрузка рецепта…", "Nilo-load ang recipe…"],
  ["Recipe not found", "Receta no encontrada", "Receita não encontrada", "Recette introuvable", "Rezept nicht gefunden", "Ricetta non trovata", "الوصفة غير موجودة", "रेसिपी नहीं मिली", "未找到食谱", "レシピが見つかりません", "레시피를 찾을 수 없음", "Рецепт не найден", "Hindi nakita ang recipe"],
  ["All recipes", "Todas las recetas", "Todas as receitas", "Toutes les recettes", "Alle Rezepte", "Tutte le ricette", "كل الوصفات", "सभी रेसिपी", "所有食谱", "すべてのレシピ", "모든 레시피", "Все рецепты", "Lahat ng recipe"],
  ["Ingredients", "Ingredientes", "Ingredientes", "Ingrédients", "Zutaten", "Ingredienti", "المكونات", "सामग्री", "食材", "材料", "재료", "Ингредиенты", "Mga sangkap"],
  ["Method", "Preparación", "Modo de preparo", "Préparation", "Zubereitung", "Preparazione", "طريقة التحضير", "विधि", "做法", "作り方", "조리법", "Приготовление", "Paraan"],
  ["Nutrition per serving", "Nutrición por porción", "Nutrição por porção", "Nutrition par portion", "Nährwerte pro Portion", "Nutrizione per porzione", "التغذية لكل حصة", "प्रति सर्विंग पोषण", "每份营养", "1人分の栄養", "1인분 영양", "Питательность на порцию", "Nutrisyon bawat serving"],
  ["Save", "Guardar", "Salvar", "Enregistrer", "Speichern", "Salva", "حفظ", "सहेजें", "保存", "保存", "저장", "Сохранить", "I-save"],
  ["Saved", "Guardada", "Salva", "Enregistrée", "Gespeichert", "Salvata", "تم الحفظ", "सहेजा गया", "已保存", "保存済み", "저장됨", "Сохранено", "Na-save"],
  ["Print", "Imprimir", "Imprimir", "Imprimer", "Drucken", "Stampa", "طباعة", "प्रिंट करें", "打印", "印刷", "인쇄", "Печать", "I-print"],
  ["Share", "Compartir", "Compartilhar", "Partager", "Teilen", "Condividi", "مشاركة", "साझा करें", "分享", "共有", "공유", "Поделиться", "Ibahagi"],
  ["Translate", "Traducir", "Traduzir", "Traduire", "Übersetzen", "Traduci", "ترجمة", "अनुवाद करें", "翻译", "翻訳", "번역", "Перевести", "Isalin"],
  ["Show original", "Ver original", "Ver original", "Voir l'original", "Original anzeigen", "Mostra originale", "عرض الأصل", "मूल देखें", "显示原文", "原文を表示", "원문 보기", "Показать оригинал", "Ipakita ang orihinal"],
  ["Translating…", "Traduciendo…", "Traduzindo…", "Traduction…", "Wird übersetzt…", "Traduzione…", "جارٍ الترجمة…", "अनुवाद हो रहा है…", "翻译中…", "翻訳中…", "번역 중…", "Перевод…", "Isinasalin…"],
  ["Translation is being set up — check back soon.", "La traducción se está configurando — vuelve pronto.", "A tradução está sendo configurada — volte em breve.", "La traduction est en cours de configuration — revenez bientôt.", "Übersetzung wird eingerichtet — bald wieder da.", "La traduzione è in fase di configurazione — riprova presto.", "جارٍ إعداد الترجمة — عد قريبًا.", "अनुवाद सेट हो रहा है — जल्द वापस आएँ।", "翻译功能正在设置中，请稍后再来。", "翻訳機能を設定中です。もう少しお待ちください。", "번역 기능을 설정 중입니다. 곧 다시 확인하세요.", "Перевод настраивается — загляните позже.", "Inaayos pa ang pagsasalin — bumalik mamaya."],
  ["Translated with Google Translate", "Traducido con Google Translate", "Traduzido com o Google Tradutor", "Traduit avec Google Traduction", "Übersetzt mit Google Translate", "Tradotto con Google Traduttore", "مترجم بواسطة ترجمة Google", "Google Translate से अनुवादित", "由 Google 翻译", "Google翻訳による翻訳", "Google 번역으로 번역됨", "Переведено Google Translate", "Isinalin gamit ang Google Translate"],
  ["Add to your meal plan", "Añade a tu plan de comidas", "Adicione ao seu plano de refeições", "Ajouter à votre planning", "Zu deinem Essensplan hinzufügen", "Aggiungi al tuo piano pasti", "أضف إلى خطة وجباتك", "अपने भोजन प्लान में जोड़ें", "加入膳食计划", "献立に追加", "식단에 추가", "Добавить в план меню", "Idagdag sa meal plan"],
  ["Add to plan", "Añadir al plan", "Adicionar ao plano", "Ajouter au planning", "Zum Plan hinzufügen", "Aggiungi al piano", "أضف إلى الخطة", "प्लान में जोड़ें", "加入计划", "プランに追加", "플랜에 추가", "В план", "Idagdag sa plan"],
  ["Day", "Día", "Dia", "Jour", "Tag", "Giorno", "اليوم", "दिन", "日期", "日", "날짜", "День", "Araw"],
  ["Meal", "Comida", "Refeição", "Repas", "Mahlzeit", "Pasto", "الوجبة", "भोजन", "餐次", "食事", "식사", "Приём пищи", "Pagkain"],
  ["Breakfast", "Desayuno", "Café da manhã", "Petit-déjeuner", "Frühstück", "Colazione", "الفطور", "नाश्ता", "早餐", "朝食", "아침", "Завтрак", "Almusal"],
  ["Lunch", "Almuerzo", "Almoço", "Déjeuner", "Mittagessen", "Pranzo", "الغداء", "दोपहर का भोजन", "午餐", "昼食", "점심", "Обед", "Tanghalian"],
  ["Dinner", "Cena", "Jantar", "Dîner", "Abendessen", "Cena", "العشاء", "रात का भोजन", "晚餐", "夕食", "저녁", "Ужин", "Hapunan"],
  ["Dessert", "Postre", "Sobremesa", "Dessert", "Dessert", "Dolce", "الحلوى", "मिठाई", "甜点", "デザート", "디저트", "Десерт", "Panghimagas"],
  ["Snack", "Merienda", "Lanche", "Collation", "Snack", "Spuntino", "وجبة خفيفة", "नाश्ता", "小吃", "軽食", "간식", "Перекус", "Meryenda"],
  ["Cooks' reviews", "Reseñas de cocineros", "Avaliações dos cozinheiros", "Avis des cuisiniers", "Bewertungen der Köche", "Recensioni dei cuochi", "آراء الطهاة", "रसोइयों की समीक्षाएँ", "厨师评价", "料理人のレビュー", "요리사 리뷰", "Отзывы поваров", "Mga review ng cook"],
  ["I made this", "Yo lo hice", "Eu fiz isso", "Je l'ai fait", "Ich habe es gekocht", "L'ho fatto io", "لقد طبخت هذا", "मैंने यह बनाया", "我做过这道菜", "作ってみました", "만들어 봤어요", "Я готовил это", "Ginawa ko ito"],
  ["Post review", "Publicar reseña", "Publicar avaliação", "Publier l'avis", "Bewertung posten", "Pubblica recensione", "نشر التقييم", "समीक्षा पोस्ट करें", "发表评价", "レビューを投稿", "리뷰 올리기", "Опубликовать отзыв", "I-post ang review"],
  ["Related recipes", "Recetas relacionadas", "Receitas relacionadas", "Recettes similaires", "Ähnliche Rezepte", "Ricette correlate", "وصفات ذات صلة", "संबंधित रेसिपी", "相关食谱", "関連レシピ", "관련 레시피", "Похожие рецепты", "Kaugnay na mga recipe"],
  ["servings", "porciones", "porções", "portions", "Portionen", "porzioni", "حصص", "सर्विंग", "份", "人分", "인분", "порций", "serving"],
  ["Prep", "Preparación", "Preparo", "Préparation", "Vorbereitung", "Preparazione", "التحضير", "तैयारी", "准备", "下準備", "준비", "Подготовка", "Paghahanda"],
  ["Cook", "Cocción", "Cozimento", "Cuisson", "Kochen", "Cottura", "الطبخ", "पकाना", "烹饪", "調理", "조리", "Готовка", "Pagluluto"],
  ["Edit recipe", "Editar receta", "Editar receita", "Modifier la recette", "Rezept bearbeiten", "Modifica ricetta", "تعديل الوصفة", "रेसिपी बदलें", "编辑食谱", "レシピを編集", "레시피 수정", "Изменить рецепт", "I-edit ang recipe"],
  ["Report this recipe", "Reportar esta receta", "Denunciar esta receita", "Signaler cette recette", "Dieses Rezept melden", "Segnala questa ricetta", "الإبلاغ عن هذه الوصفة", "इस रेसिपी की रिपोर्ट करें", "举报此食谱", "このレシピを報告", "이 레시피 신고", "Пожаловаться на рецепт", "I-report ang recipe"],
  // ---- auth ----
  ["Welcome back, cook", "Bienvenido de nuevo, cocinero", "Bem-vindo de volta, cozinheiro", "Bon retour, cuisinier", "Willkommen zurück, Koch", "Bentornato, cuoco", "مرحبًا بعودتك أيها الطاهي", "वापसी पर स्वागत है, रसोइए", "欢迎回来，厨师", "お帰りなさい、料理人さん", "다시 오셨네요, 요리사님", "С возвращением, повар", "Maligayang pagbabalik, cook"],
  ["Join Recipe Rally", "Únete a Recipe Rally", "Junte-se ao Recipe Rally", "Rejoignez Recipe Rally", "Recipe Rally beitreten", "Unisciti a Recipe Rally", "انضم إلى Recipe Rally", "Recipe Rally से जुड़ें", "加入 Recipe Rally", "Recipe Rallyに参加", "Recipe Rally 가입", "Присоединяйтесь к Recipe Rally", "Sumali sa Recipe Rally"],
  ["Email", "Correo electrónico", "E-mail", "E-mail", "E-Mail", "E-mail", "البريد الإلكتروني", "ईमेल", "邮箱", "メール", "이메일", "Эл. почта", "Email"],
  ["Password", "Contraseña", "Senha", "Mot de passe", "Passwort", "Password", "كلمة المرور", "पासवर्ड", "密码", "パスワード", "비밀번호", "Пароль", "Password"],
  ["Confirm password", "Confirmar contraseña", "Confirmar senha", "Confirmer le mot de passe", "Passwort bestätigen", "Conferma password", "تأكيد كلمة المرور", "पासवर्ड की पुष्टि करें", "确认密码", "パスワード確認", "비밀번호 확인", "Подтвердите пароль", "Kumpirmahin ang password"],
  ["Display name", "Nombre visible", "Nome de exibição", "Nom affiché", "Anzeigename", "Nome visualizzato", "اسم العرض", "प्रदर्शन नाम", "显示名称", "表示名", "표시 이름", "Отображаемое имя", "Display name"],
  ["Create account", "Crear cuenta", "Criar conta", "Créer un compte", "Konto erstellen", "Crea account", "إنشاء حساب", "खाता बनाएँ", "创建账户", "アカウント作成", "계정 만들기", "Создать аккаунт", "Gumawa ng account"],
  ["Please wait…", "Espera…", "Aguarde…", "Veuillez patienter…", "Bitte warten…", "Attendere…", "يرجى الانتظار…", "कृपया प्रतीक्षा करें…", "请稍候…", "お待ちください…", "잠시만요…", "Подождите…", "Sandali lang…"],
  ["Forgot password?", "¿Olvidaste tu contraseña?", "Esqueceu a senha?", "Mot de passe oublié ?", "Passwort vergessen?", "Password dimenticata?", "نسيت كلمة المرور؟", "पासवर्ड भूल गए?", "忘记密码？", "パスワードをお忘れですか？", "비밀번호를 잊으셨나요?", "Забыли пароль?", "Nakalimutan ang password?"],
  ["Show", "Mostrar", "Mostrar", "Afficher", "Anzeigen", "Mostra", "إظهار", "दिखाएँ", "显示", "表示", "보기", "Показать", "Ipakita"],
  ["Hide", "Ocultar", "Ocultar", "Masquer", "Ausblenden", "Nascondi", "إخفاء", "छिपाएँ", "隐藏", "非表示", "숨기기", "Скрыть", "Itago"],
  // ---- planner / shopping ----
  ["Menu planner", "Planificador de menús", "Planejador de cardápio", "Planning de menus", "Menüplaner", "Pianificatore menu", "مخطط القائمة", "मेनू प्लानर", "菜单计划", "献立プランナー", "메뉴 플래너", "Планировщик меню", "Menu planner"],
  ["Your week, planned", "Tu semana, planificada", "Sua semana, planejada", "Votre semaine, planifiée", "Deine Woche, geplant", "La tua settimana, pianificata", "أسبوعك مخطط", "आपका सप्ताह, योजनाबद्ध", "你的一周，已计划好", "1週間を計画", "한 주 계획 완료", "Ваша неделя спланирована", "Ang linggo mo, naka-plano"],
  ["Nothing planned.", "Nada planificado.", "Nada planejado.", "Rien de prévu.", "Nichts geplant.", "Niente in programma.", "لا شيء مخطط.", "कुछ योजनाबद्ध नहीं।", "暂无计划。", "予定はありません。", "계획이 없습니다.", "Ничего не запланировано.", "Walang naka-plano."],
  ["Today", "Hoy", "Hoje", "Aujourd'hui", "Heute", "Oggi", "اليوم", "आज", "今天", "今日", "오늘", "Сегодня", "Ngayon"],
  ["Servings", "Porciones", "Porções", "Portions", "Portionen", "Porzioni", "الحصص", "सर्विंग", "份数", "人数", "인분", "Порции", "Serving"],
  ["Recipe", "Receta", "Receita", "Recette", "Rezept", "Ricetta", "الوصفة", "रेसिपी", "食谱", "レシピ", "레시피", "Рецепт", "Recipe"],
  ["From your menu to the store", "De tu menú a la tienda", "Do seu cardápio para a loja", "De votre menu au magasin", "Von deinem Menü in den Laden", "Dal menu al negozio", "من قائمتك إلى المتجر", "आपके मेनू से दुकान तक", "从菜单到商店", "献立からお店へ", "메뉴에서 마트까지", "От меню — в магазин", "Mula menu hanggang tindahan"],
  ["Nothing to buy yet", "Nada que comprar todavía", "Nada para comprar ainda", "Rien à acheter pour le moment", "Noch nichts zu kaufen", "Niente da comprare ancora", "لا شيء للشراء بعد", "अभी खरीदने को कुछ नहीं", "暂无要买的东西", "買うものはまだありません", "아직 살 것이 없습니다", "Пока нечего покупать", "Wala pang bibilhin"],
  ["Building your list…", "Creando tu lista…", "Criando sua lista…", "Création de votre liste…", "Deine Liste wird erstellt…", "Creazione lista…", "جارٍ إنشاء قائمتك…", "आपकी सूची बन रही है…", "正在生成清单…", "リストを作成中…", "목록 만드는 중…", "Составляем список…", "Ginagawa ang listahan…"],
  ["Add item", "Añadir artículo", "Adicionar item", "Ajouter un article", "Artikel hinzufügen", "Aggiungi articolo", "إضافة عنصر", "आइटम जोड़ें", "添加物品", "項目を追加", "항목 추가", "Добавить товар", "Magdagdag ng item"],
  ["Print list", "Imprimir lista", "Imprimir lista", "Imprimer la liste", "Liste drucken", "Stampa lista", "طباعة القائمة", "सूची प्रिंट करें", "打印清单", "リストを印刷", "목록 인쇄", "Печать списка", "I-print ang listahan"],
  ["Share list", "Compartir lista", "Compartilhar lista", "Partager la liste", "Liste teilen", "Condividi lista", "مشاركة القائمة", "सूची साझा करें", "分享清单", "リストを共有", "목록 공유", "Поделиться списком", "Ibahagi ang listahan"],
  // ---- blog ----
  ["The Recipe Rally Blog", "El blog de Recipe Rally", "O blog do Recipe Rally", "Le blog Recipe Rally", "Der Recipe Rally Blog", "Il blog di Recipe Rally", "مدونة Recipe Rally", "Recipe Rally ब्लॉग", "Recipe Rally 博客", "Recipe Rallyブログ", "Recipe Rally 블로그", "Блог Recipe Rally", "Ang Recipe Rally Blog"],
  ["Search the blog", "Buscar en el blog", "Buscar no blog", "Rechercher dans le blog", "Blog durchsuchen", "Cerca nel blog", "ابحث في المدونة", "ब्लॉग खोजें", "搜索博客", "ブログを検索", "블로그 검색", "Поиск по блогу", "Maghanap sa blog"],
  ["Recent posts", "Publicaciones recientes", "Posts recentes", "Articles récents", "Neueste Beiträge", "Articoli recenti", "أحدث المقالات", "हाल की पोस्ट", "最近文章", "最近の投稿", "최근 글", "Недавние посты", "Mga bagong post"],
  ["No blog posts yet — be the first", "Aún no hay publicaciones — sé el primero", "Ainda não há posts — seja o primeiro", "Aucun article pour le moment — soyez le premier", "Noch keine Blogbeiträge — sei der Erste", "Nessun articolo ancora — sii il primo", "لا مقالات بعد — كن الأول", "अभी कोई ब्लॉग पोस्ट नहीं — पहले बनें", "暂无博客文章——来写第一篇", "ブログ記事はまだありません。最初の一人になろう", "아직 블로그 글이 없습니다. 첫 글을 써 보세요", "Пока нет постов — станьте первым", "Wala pang blog post — ikaw ang mauna"],
  ["Loading the blog…", "Cargando el blog…", "Carregando o blog…", "Chargement du blog…", "Blog wird geladen…", "Caricamento blog…", "جارٍ تحميل المدونة…", "ब्लॉग लोड हो रहा है…", "博客加载中…", "ブログを読み込み中…", "블로그 불러오는 중…", "Загрузка блога…", "Nilo-load ang blog…"],
  ["Written by", "Escrito por", "Escrito por", "Écrit par", "Geschrieben von", "Scritto da", "بقلم", "लेखक", "作者", "著者", "작성자", "Автор", "Isinulat ni"],
  ["Join the conversation", "Únete a la conversación", "Participe da conversa", "Rejoignez la conversation", "Mach mit im Gespräch", "Unisciti alla conversazione", "انضم إلى المحادثة", "बातचीत में शामिल हों", "加入讨论", "会話に参加", "대화에 참여하기", "Присоединяйтесь к обсуждению", "Sumali sa usapan"],
  ["Post not found", "Publicación no encontrada", "Post não encontrado", "Article introuvable", "Beitrag nicht gefunden", "Articolo non trovato", "المقال غير موجود", "पोस्ट नहीं मिली", "未找到文章", "記事が見つかりません", "글을 찾을 수 없음", "Пост не найден", "Hindi nakita ang post"],
  ["Comments", "Comentarios", "Comentários", "Commentaires", "Kommentare", "Commenti", "التعليقات", "टिप्पणियाँ", "评论", "コメント", "댓글", "Комментарии", "Mga komento"],
  // ---- profile / misc ----
  ["Favorites", "Favoritos", "Favoritos", "Favoris", "Favoriten", "Preferiti", "المفضلة", "पसंदीदा", "收藏", "お気に入り", "즐겨찾기", "Избранное", "Mga paborito"],
  ["Activity", "Actividad", "Atividade", "Activité", "Aktivität", "Attività", "النشاط", "गतिविधि", "动态", "アクティビティ", "활동", "Активность", "Aktibidad"],
  ["Followers", "Seguidores", "Seguidores", "Abonnés", "Follower", "Follower", "المتابعون", "फ़ॉलोअर", "关注者", "フォロワー", "팔로워", "Подписчики", "Mga follower"],
  ["Following", "Siguiendo", "Seguindo", "Abonnements", "Folge ich", "Seguiti", "أتابع", "फ़ॉलो कर रहे हैं", "正在关注", "フォロー中", "팔로잉", "Подписки", "Mga pina-follow"],
  ["Follow", "Seguir", "Seguir", "Suivre", "Folgen", "Segui", "متابعة", "फ़ॉलो करें", "关注", "フォロー", "팔로우", "Подписаться", "I-follow"],
  ["Unfollow", "Dejar de seguir", "Deixar de seguir", "Ne plus suivre", "Entfolgen", "Non seguire più", "إلغاء المتابعة", "अनफ़ॉलो करें", "取消关注", "フォロー解除", "팔로우 취소", "Отписаться", "I-unfollow"],
  ["Bio", "Biografía", "Bio", "Bio", "Bio", "Bio", "نبذة", "परिचय", "简介", "自己紹介", "소개", "О себе", "Bio"],
  ["Location", "Ubicación", "Localização", "Lieu", "Ort", "Luogo", "الموقع", "स्थान", "地点", "場所", "위치", "Местоположение", "Lokasyon"],
  ["Loading your profile…", "Cargando tu perfil…", "Carregando seu perfil…", "Chargement de votre profil…", "Dein Profil wird geladen…", "Caricamento profilo…", "جارٍ تحميل ملفك…", "आपकी प्रोफ़ाइल लोड हो रही है…", "个人资料加载中…", "プロフィールを読み込み中…", "프로필 불러오는 중…", "Загрузка профиля…", "Nilo-load ang profile…"],
  ["Save changes", "Guardar cambios", "Salvar alterações", "Enregistrer", "Änderungen speichern", "Salva modifiche", "حفظ التغييرات", "बदलाव सहेजें", "保存更改", "変更を保存", "변경 사항 저장", "Сохранить изменения", "I-save ang pagbabago"],
  ["Cancel", "Cancelar", "Cancelar", "Annuler", "Abbrechen", "Annulla", "إلغاء", "रद्द करें", "取消", "キャンセル", "취소", "Отмена", "Kanselahin"],
  ["Delete", "Eliminar", "Excluir", "Supprimer", "Löschen", "Elimina", "حذف", "हटाएँ", "删除", "削除", "삭제", "Удалить", "Tanggalin"],
  ["Loading…", "Cargando…", "Carregando…", "Chargement…", "Lädt…", "Caricamento…", "جارٍ التحميل…", "लोड हो रहा है…", "加载中…", "読み込み中…", "불러오는 중…", "Загрузка…", "Nilo-load…"],
  ["Show more", "Mostrar más", "Mostrar mais", "Afficher plus", "Mehr anzeigen", "Mostra altro", "عرض المزيد", "और दिखाएँ", "显示更多", "もっと見る", "더 보기", "Показать ещё", "Ipakita pa"],
  ["Show more recipes", "Mostrar más recetas", "Mostrar mais receitas", "Afficher plus de recettes", "Mehr Rezepte anzeigen", "Mostra altre ricette", "عرض المزيد من الوصفات", "और रेसिपी दिखाएँ", "显示更多食谱", "レシピをもっと見る", "레시피 더 보기", "Показать ещё рецепты", "Ipakita pa ang mga recipe"],
  ["Save profile", "Guardar perfil", "Salvar perfil", "Enregistrer le profil", "Profil speichern", "Salva profilo", "حفظ الملف الشخصي", "प्रोफ़ाइल सहेजें", "保存资料", "プロフィールを保存", "프로필 저장", "Сохранить профиль", "I-save ang profile"],
  ["Add", "Añadir", "Adicionar", "Ajouter", "Hinzufügen", "Aggiungi", "إضافة", "जोड़ें", "添加", "追加", "추가", "Добавить", "Idagdag"],
  ["Blog posts", "Publicaciones", "Posts do blog", "Articles", "Blogbeiträge", "Articoli", "المقالات", "ब्लॉग पोस्ट", "博客文章", "ブログ記事", "블로그 글", "Посты блога", "Mga blog post"],
  ["Pick a language first", "Elige primero un idioma", "Escolha um idioma primeiro", "Choisissez d'abord une langue", "Wähle zuerst eine Sprache", "Scegli prima una lingua", "اختر لغة أولًا", "पहले भाषा चुनें", "请先选择语言", "まず言語を選んでください", "먼저 언어를 선택하세요", "Сначала выберите язык", "Pumili muna ng wika"],
];

const STRINGS: Record<string, Partial<Record<Lang, string>>> = {};
for (const row of ROWS) {
  const entry: Partial<Record<Lang, string>> = {};
  LANG_ORDER.forEach((code, i) => {
    if (row[i]) entry[code] = row[i];
  });
  STRINGS[row[0]] = entry;
}

const STORAGE_KEY = "rr-lang";

function detectLanguage(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // storage unavailable (private mode) — fall through to browser language
  }
  const nav = (navigator.language || "en").slice(0, 2).toLowerCase();
  return isLang(nav) ? nav : "en";
}

let currentLang: Lang = typeof window === "undefined" ? "en" : detectLanguage();
const listeners = new Set<() => void>();

function applyDocumentLang(lang: Lang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl(lang) ? "rtl" : "ltr";
}

export function getLanguage(): Lang {
  return currentLang;
}

export function setLanguage(lang: Lang) {
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // best-effort persistence
  }
  applyDocumentLang(lang);
  listeners.forEach((fn) => fn());
}

applyDocumentLang(currentLang);

/** Translate an English UI string; falls back to English when untranslated. */
export function t(english: string, lang: Lang = currentLang): string {
  if (lang === "en") return english;
  return STRINGS[english]?.[lang] ?? english;
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React hook: current language, setter, and t() bound to it. Re-renders on change. */
export function useI18n(): { lang: Lang; setLang: (lang: Lang) => void; t: (english: string) => string } {
  const lang = useSyncExternalStore(subscribe, getLanguage, () => "en" as Lang);
  return { lang, setLang: setLanguage, t: (english: string) => t(english, lang) };
}
