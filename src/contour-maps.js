(() => {
  "use strict";
  const { boot, byId, clamp } = window.Topo;

  // ------------------------------------------------------------------ Проєкції
  const RAD = Math.PI / 180;
  // Азимутальна рівновелика проєкція Ламберта (для материків).
  const laea = (lon0, lat0) => {
    const l0 = lon0 * RAD;
    const sp0 = Math.sin(lat0 * RAD);
    const cp0 = Math.cos(lat0 * RAD);
    return (lon, lat) => {
      const l = lon * RAD - l0;
      const p = lat * RAD;
      const cp = Math.cos(p);
      const sp = Math.sin(p);
      const cl = Math.cos(l);
      const k = Math.sqrt(2 / Math.max(1e-9, 1 + sp0 * sp + cp0 * cp * cl));
      return [k * cp * Math.sin(l), k * (cp0 * sp - sp0 * cp * cl)];
    };
  };
  // Проєкція Natural Earth (для карти світу).
  const naturalEarth = (lon, lat) => {
    const l = lon * RAD;
    const p = lat * RAD;
    const p2 = p * p;
    const p4 = p2 * p2;
    return [
      l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4))),
      p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))
    ];
  };

  // ------------------------------------------------------------------ Карти
  // Відповіді: [назва, довгота, широта, тип]. Типи: p — вершина, v — вулкан, c — місто, k — столиця/станція,
  // x — точка, r — область/форма рельєфу, w — водний об’єкт, i — річка, l — озеро.
  const MAPS = {
    world: {
      title: "Світ",
      projection: naturalEarth,
      half: 2.76,
      aspect: 1.92,
      grid: 30,
      tasks: [
        "Підпиши назви материків і океанів.",
        "Обведи червоним екватор і нульовий меридіан, синім — тропіки та полярні кола.",
        "Познач стрілками теплі (червоні) й холодні (сині) океанічні течії.",
        "Познач Україну та її столицю Київ."
      ],
      answers: [
        ["Євразія", 85, 52, "r"], ["Африка", 20, 8, "r"], ["Північна Америка", -100, 45, "r"], ["Південна Америка", -60, -12, "r"],
        ["Австралія", 134, -25, "r"], ["Антарктида", 30, -80, "r"],
        ["Тихий океан", -150, 5, "w"], ["Тихий океан", 165, -15, "w"], ["Атлантичний океан", -38, 22, "w"], ["Атлантичний океан", -15, -25, "w"],
        ["Індійський океан", 78, -22, "w"], ["Північний Льодовитий океан", 0, 85, "w"], ["Південний океан", 100, -60, "w"],
        ["Київ", 30.52, 50.45, "k"]
      ]
    },
    eurasia: {
      title: "Євразія",
      projection: laea(88, 47),
      half: 1.38,
      aspect: 1.5,
      offset: [0, 0.02],
      grid: 10,
      tasks: [
        "Підпиши океани, що омивають Євразію, та найбільші моря.",
        "Познач крайні точки материка: мис Челюскін, мис Піай, мис Рока, мис Дежньова.",
        "Познач найвищу вершину світу — гору Джомолунгму (Еверест).",
        "Підпиши гори: Гімалаї, Альпи, Кавказ, Уральські гори, Тянь-Шань.",
        "Покажи річки Об, Єнісей, Лена, Янцзи, Хуанхе, Ганг, Дунай, Дніпро та озера Каспійське море і Байкал.",
        "Познач півострови: Скандинавський, Аравійський, Індостан, Індокитай, Камчатка."
      ],
      answers: [
        ["мис Челюскін", 104.3, 77.7, "x"], ["мис Піай", 103.5, 1.27, "x"], ["мис Рока", -9.5, 38.78, "x"], ["мис Дежньова", -169.7, 66.08, "x"],
        ["Джомолунгма, 8849 м", 86.93, 27.99, "p"], ["Ельбрус, 5642 м", 42.44, 43.35, "p"], ["Монблан, 4808 м", 6.87, 45.83, "p"],
        ["Ключевська Сопка", 160.64, 56.06, "v"], ["Фудзі", 138.73, 35.36, "v"], ["Етна", 15, 37.75, "v"],
        ["Гімалаї", 80, 31, "r"], ["Альпи", 11, 47.3, "r"], ["Кавказ", 46, 42, "r"], ["Уральські гори", 59.5, 60, "r"], ["Тянь-Шань", 80, 42, "r"],
        ["Тибетське нагір’я", 89, 33.5, "r"], ["Східноєвропейська рівнина", 40, 55, "r"], ["Західносибірська рівнина", 75, 61, "r"],
        ["р. Об", 69, 62, "i"], ["р. Єнісей", 88, 65, "i"], ["р. Лена", 127, 63, "i"], ["р. Янцзи", 112, 30.3, "i"], ["р. Хуанхе", 113, 35, "i"],
        ["р. Ганг", 84, 25.4, "i"], ["р. Інд", 70, 27, "i"], ["р. Дунай", 22, 44.6, "i"], ["р. Дніпро", 33.5, 49, "i"], ["р. Волга", 45.5, 48.5, "i"],
        ["Каспійське море", 51, 42, "l"], ["оз. Байкал", 108, 53.5, "l"],
        ["Північний Льодовитий океан", 80, 78, "w"], ["Тихий океан", 160, 35, "w"], ["Індійський океан", 80, 2, "w"], ["Атлантичний океан", -20, 45, "w"],
        ["Середземне море", 18, 35, "w"], ["Чорне море", 34, 43.2, "w"], ["Аравійське море", 64, 15, "w"], ["Південнокитайське море", 114, 14, "w"],
        ["Скандинавський п-ів", 15, 64, "r"], ["Аравійський п-ів", 46, 22, "r"], ["п-ів Індостан", 78, 18, "r"], ["п-ів Індокитай", 103, 16, "r"],
        ["п-ів Камчатка", 158.5, 54, "r"], ["Київ", 30.52, 50.45, "k"]
      ]
    },
    europe: {
      title: "Європа",
      projection: laea(18, 53),
      half: 0.5,
      aspect: 1.12,
      offset: [0.02, 0],
      grid: 10,
      tasks: [
        "Підпиши моря, що омивають Європу, та протоки Гібралтарську, Ла-Манш, Босфор.",
        "Познач гори Альпи, Карпати, Піренеї, Скандинавські, Уральські; вершини Монблан і Говерла.",
        "Покажи річки Дунай, Дніпро, Волга, Рейн, Вісла.",
        "Підпиши острови Велика Британія, Ісландія та півострови Скандинавський, Піренейський, Апеннінський, Балканський, Кримський.",
        "Познач Україну та її столицю."
      ],
      answers: [
        ["Монблан, 4808 м", 6.87, 45.83, "p"], ["Говерла, 2061 м", 24.5, 48.16, "p"], ["Ельбрус, 5642 м", 42.44, 43.35, "p"],
        ["Везувій", 14.43, 40.82, "v"], ["Етна", 15, 37.75, "v"], ["Гекла", -19.67, 63.99, "v"],
        ["Альпи", 11, 47.2, "r"], ["Карпати", 25.5, 46.5, "r"], ["Піренеї", 0.5, 42.6, "r"], ["Скандинавські гори", 14, 65, "r"], ["Уральські гори", 59, 58, "r"], ["Кавказ", 45, 42, "r"],
        ["р. Дунай", 22, 44.6, "i"], ["р. Дніпро", 33.5, 49, "i"], ["р. Волга", 45.5, 48.5, "i"], ["р. Рейн", 7.6, 50.3, "i"], ["р. Вісла", 20.5, 52.6, "i"],
        ["Середземне море", 17, 36, "w"], ["Чорне море", 34, 43.2, "w"], ["Балтійське море", 19, 56, "w"], ["Північне море", 3.5, 56, "w"],
        ["Норвезьке море", 3, 67, "w"], ["Баренцове море", 40, 73, "w"], ["Атлантичний океан", -20, 48, "w"],
        ["Гібралтарська протока", -5.6, 35.95, "x"], ["Ла-Манш", -1, 50.2, "x"], ["Босфор", 29.05, 41.1, "x"],
        ["о. Велика Британія", -2, 53.5, "r"], ["о. Ісландія", -18, 64.9, "r"], ["Скандинавський п-ів", 17, 62, "r"], ["Піренейський п-ів", -4, 40, "r"],
        ["Апеннінський п-ів", 13.5, 42.5, "r"], ["Балканський п-ів", 22, 42, "r"], ["Кримський п-ів", 34.2, 45.2, "r"], ["Київ", 30.52, 50.45, "k"]
      ]
    },
    africa: {
      title: "Африка",
      projection: laea(18, 3),
      half: 0.7,
      aspect: 0.98,
      grid: 10,
      tasks: [
        "Підпиши океани й моря, що омивають Африку.",
        "Познач крайні точки материка: мис Рас-Енгела, мис Агульяс, мис Альмаді, мис Рас-Гафун.",
        "Познач найвищу вершину — вулкан Кіліманджаро (5895 м).",
        "Покажи річки Ніл, Конго, Нігер, Замбезі та озера Вікторія, Танганьїка, Ньяса, Чад.",
        "Заштрихуй пустелі Сахара, Наміб і Калахарі.",
        "Підпиши гори Атлас, Драконові гори та Ефіопське нагір’я, острів Мадагаскар."
      ],
      answers: [
        ["мис Рас-Енгела", 9.75, 37.34, "x"], ["мис Агульяс", 20, -34.83, "x"], ["мис Альмаді", -17.53, 14.74, "x"], ["мис Рас-Гафун", 51.41, 10.43, "x"],
        ["Кіліманджаро, 5895 м", 37.36, -3.07, "v"], ["Камерун, 4040 м", 9.17, 4.2, "v"],
        ["гори Атлас", -4.5, 32, "r"], ["Драконові гори", 29.5, -29.5, "r"], ["Ефіопське нагір’я", 39, 10, "r"],
        ["Сахара", 5, 23, "r"], ["Наміб", 14.8, -23, "r"], ["Калахарі", 22, -23.5, "r"],
        ["р. Ніл", 31.4, 22.5, "i"], ["р. Конго", 18.3, 0.3, "i"], ["р. Нігер", -2, 16.5, "i"], ["р. Замбезі", 29, -16.3, "i"],
        ["оз. Вікторія", 33, -1, "l"], ["оз. Танганьїка", 29.6, -6.3, "l"], ["оз. Ньяса", 34.6, -12, "l"], ["оз. Чад", 14.3, 13.2, "l"],
        ["Атлантичний океан", -20, -5, "w"], ["Індійський океан", 62, -12, "w"], ["Середземне море", 18, 34.5, "w"], ["Червоне море", 38.5, 19.5, "w"],
        ["Гвінейська затока", 3, 2, "w"], ["Мозамбіцька протока", 40.5, -18, "w"],
        ["о. Мадагаскар", 46.8, -19.5, "r"], ["Суецький канал", 32.35, 30.6, "x"], ["Гібралтарська протока", -5.6, 35.95, "x"], ["Каїр", 31.24, 30.04, "c"]
      ]
    },
    northAmerica: {
      title: "Північна Америка",
      projection: laea(-96, 50),
      half: 0.98,
      aspect: 1.08,
      offset: [0, -0.02],
      grid: 10,
      tasks: [
        "Підпиши океани, моря й затоки, що омивають Північну Америку.",
        "Познач крайні точки: мис Мерчісон, мис Мар’ято, мис Принца Уельського, мис Сент-Чарльз.",
        "Познач найвищу вершину — гору Мак-Кінлі (Деналі).",
        "Підпиши Кордильєри та Аппалачі, Великі та Центральні рівнини.",
        "Покажи річки Міссісіпі, Міссурі, Маккензі, Юкон, Колорадо, Святого Лаврентія та Великі озера.",
        "Підпиши острів Гренландія, півострови Лабрадор, Флорида, Каліфорнія, Аляска."
      ],
      answers: [
        ["мис Мерчісон", -94.4, 71.97, "x"], ["мис Мар’ято", -80.9, 7.2, "x"], ["мис Принца Уельського", -168.1, 65.6, "x"], ["мис Сент-Чарльз", -55.6, 52.2, "x"],
        ["Мак-Кінлі (Деналі), 6190 м", -151, 63.07, "p"], ["Орісаба", -97.27, 19.03, "v"],
        ["Кордильєри", -116, 47, "r"], ["Аппалачі", -79, 38.5, "r"], ["Великі рівнини", -104, 42, "r"], ["Центральні рівнини", -92, 41, "r"], ["Мексиканське нагір’я", -103, 24.5, "r"],
        ["р. Міссісіпі", -91, 33, "i"], ["р. Міссурі", -100.5, 45, "i"], ["р. Маккензі", -126, 65, "i"], ["р. Юкон", -157, 64.8, "i"], ["р. Колорадо", -112.5, 36.2, "i"], ["р. Св. Лаврентія", -71, 47, "i"],
        ["Великі озера", -84, 45.5, "l"], ["Велике Солоне озеро", -112.5, 41.1, "l"], ["Велике Ведмеже озеро", -121, 66, "l"], ["Велике Невільниче озеро", -114.5, 61.6, "l"],
        ["Тихий океан", -135, 35, "w"], ["Атлантичний океан", -50, 35, "w"], ["Північний Льодовитий океан", -140, 75, "w"], ["Мексиканська затока", -90, 25.5, "w"],
        ["Гудзонова затока", -86, 59, "w"], ["Карибське море", -75, 15, "w"],
        ["о. Гренландія", -41, 73, "r"], ["п-ів Лабрадор", -63, 54, "r"], ["п-ів Флорида", -81.5, 28, "r"], ["п-ів Каліфорнія", -113, 28.5, "r"], ["Аляска", -155, 67, "r"],
        ["Панамський канал", -79.7, 9.1, "x"]
      ]
    },
    southAmerica: {
      title: "Південна Америка",
      projection: laea(-60, -20),
      half: 0.6,
      aspect: 0.8,
      offset: [0, 0.03],
      grid: 10,
      tasks: [
        "Підпиши океани, що омивають материк, та Карибське море.",
        "Познач крайні точки: мис Гальїнас, мис Фроуерд, мис Паріньяс, мис Кабу-Бранку.",
        "Познач найвищу вершину — гору Аконкагуа (6961 м).",
        "Підпиши Анди, Бразильське та Гвіанське плоскогір’я, Амазонську низовину.",
        "Покажи річки Амазонка, Парана, Оріноко та озеро Тітікака.",
        "Познач водоспади Анхель та Ігуасу, пустелю Атакама."
      ],
      answers: [
        ["мис Гальїнас", -71.67, 12.46, "x"], ["мис Фроуерд", -71.3, -53.9, "x"], ["мис Паріньяс", -81.33, -4.68, "x"], ["мис Кабу-Бранку", -34.79, -7.15, "x"],
        ["Аконкагуа, 6961 м", -70.01, -32.65, "p"], ["Котопахі", -78.44, -0.68, "v"],
        ["Анди", -72, -14, "r"], ["Амазонська низовина", -63, -5, "r"], ["Бразильське плоскогір’я", -47, -15, "r"], ["Гвіанське плоскогір’я", -59, 3.5, "r"],
        ["Ла-Платська низовина", -61, -27, "r"], ["Патагонія", -69, -45, "r"], ["Атакама", -69.5, -23.5, "r"],
        ["р. Амазонка", -56, -2.3, "i"], ["р. Парана", -59.5, -29, "i"], ["р. Оріноко", -64, 8, "i"],
        ["оз. Тітікака", -69.3, -15.8, "l"], ["оз. Маракайбо", -71.6, 9.8, "l"],
        ["водоспад Анхель", -62.54, 5.97, "x"], ["водоспад Ігуасу", -54.44, -25.69, "x"],
        ["Тихий океан", -90, -25, "w"], ["Атлантичний океан", -30, -25, "w"], ["Карибське море", -75, 14, "w"], ["протока Дрейка", -65, -57.5, "w"]
      ]
    },
    australia: {
      title: "Австралія",
      projection: laea(138, -26),
      half: 0.48,
      aspect: 1.2,
      grid: 10,
      tasks: [
        "Підпиши океани й моря, що омивають Австралію.",
        "Познач крайні точки: мис Йорк, мис Південно-Східний, мис Стіп-Пойнт, мис Байрон.",
        "Познач найвищу вершину — гору Косцюшко (2228 м).",
        "Підпиши Великий Вододільний хребет, Центральну низовину, Західноавстралійське плоскогір’я.",
        "Покажи річки Муррей і Дарлінг, озеро Ейр.",
        "Заштрихуй пустелі Велика Піщана та Велика пустеля Вікторія; познач Великий Бар’єрний риф."
      ],
      answers: [
        ["мис Йорк", 142.53, -10.69, "x"], ["мис Південно-Східний", 146.37, -39.13, "x"], ["мис Стіп-Пойнт", 113.15, -26.15, "x"], ["мис Байрон", 153.64, -28.64, "x"],
        ["Косцюшко, 2228 м", 148.26, -36.46, "p"],
        ["Великий Вододільний хребет", 147, -22, "r"], ["Центральна низовина", 140, -26, "r"], ["Західноавстралійське плоскогір’я", 119, -28, "r"],
        ["Велика Піщана пустеля", 124, -20.5, "r"], ["Велика пустеля Вікторія", 129, -29, "r"],
        ["р. Муррей", 141.5, -34.2, "i"], ["р. Дарлінг", 145, -31, "i"], ["оз. Ейр", 137.3, -28.4, "l"],
        ["Великий Бар’єрний риф", 148.5, -18, "x"],
        ["Індійський океан", 105, -28, "w"], ["Тихий океан", 165, -30, "w"], ["Коралове море", 154, -16, "w"], ["Тасманове море", 158, -38, "w"],
        ["Тиморське море", 127, -11.5, "w"], ["затока Карпентарія", 139.5, -14.5, "w"], ["Велика Австралійська затока", 131, -35, "w"],
        ["о. Тасманія", 146.5, -42, "r"], ["о. Нова Гвінея", 143, -6, "r"], ["Канберра", 149.13, -35.28, "k"]
      ]
    },
    antarctica: {
      title: "Антарктида",
      projection: laea(0, -90),
      half: 0.62,
      aspect: 1.2,
      grid: 10,
      tasks: [
        "Підпиши Південний океан і моря Росса, Уедделла, Амундсена.",
        "Познач Південний полюс і полюс відносної недосяжності.",
        "Познач найвищу вершину — масив Вінсон (4892 м) і вулкан Еребус.",
        "Покажи Антарктичний півострів і шельфові льодовики Росса та Ронне.",
        "Познач українську антарктичну станцію «Академік Вернадський»."
      ],
      answers: [
        ["Південний полюс", 0, -90, "x"], ["Полюс недосяжності", 54.97, -82.06, "x"], ["масив Вінсон, 4892 м", -85.62, -78.53, "p"], ["вулкан Еребус", 167.15, -77.53, "v"],
        ["Антарктичний п-ів", -63, -66.5, "r"], ["ст. «Академік Вернадський»", -64.26, -65.25, "k"],
        ["шельфовий льодовик Росса", -175, -81.5, "r"], ["шельфовий льодовик Ронне", -62, -78.5, "r"], ["Трансантарктичні гори", 160, -82, "r"],
        ["море Росса", -175, -74, "w"], ["море Уедделла", -45, -72, "w"], ["море Амундсена", -112, -72, "w"], ["Південний океан", 60, -60, "w"]
      ]
    },
    ukraine: {
      title: "Україна",
      projection: laea(31.3, 48.5),
      half: 0.122,
      aspect: 1.46,
      offset: [0, -0.004],
      grid: 2,
      detail: "ukraine",
      tasks: [
        "Познач крайні точки України.",
        "Підпиши Чорне й Азовське моря та Керченську протоку.",
        "Покажи Українські Карпати й Кримські гори; познач вершини Говерла та Роман-Кош.",
        "Підпиши низовини (Поліська, Придніпровська, Причорноморська) та височини (Волинська, Подільська, Придніпровська, Донецький кряж).",
        "Покажи річки Дніпро, Дністер, Південний Буг, Сіверський Донець, Десна, Прип’ять, Дунай.",
        "Познач столицю — Київ — та обласні центри свого регіону."
      ],
      answers: [
        ["Говерла, 2061 м", 24.5, 48.16, "p"], ["Роман-Кош, 1545 м", 34.24, 44.61, "p"],
        ["Карпати", 23.3, 48.6, "r"], ["Кримські гори", 34.9, 44.85, "r"], ["Поліська низовина", 26.5, 51.6, "r"], ["Придніпровська низовина", 32.5, 50, "r"],
        ["Причорноморська низовина", 32, 46.8, "r"], ["Волинська височина", 25.3, 50.6, "r"], ["Подільська височина", 27, 49.3, "r"],
        ["Придніпровська височина", 30, 48.6, "r"], ["Донецький кряж", 38.5, 48.2, "r"],
        ["р. Дніпро", 33.5, 49, "i"], ["р. Дністер", 28, 48.25, "i"], ["р. Південний Буг", 30.8, 48, "i"], ["р. Сіверський Донець", 37.3, 49.2, "i"],
        ["р. Десна", 33, 51.8, "i"], ["р. Прип’ять", 29.5, 51.45, "i"], ["р. Дунай", 29.2, 45.35, "i"],
        ["Чорне море", 32.5, 44, "w"], ["Азовське море", 36.5, 46.1, "w"], ["Керченська протока", 36.55, 45.3, "x"],
        ["Київ", 30.52, 50.45, "k"], ["Львів", 24.03, 49.84, "c"], ["Харків", 36.23, 49.99, "c"], ["Одеса", 30.73, 46.48, "c"], ["Дніпро", 35.05, 48.46, "c"],
        ["Запоріжжя", 35.14, 47.84, "c"], ["Сімферополь", 34.1, 44.95, "c"], ["Ужгород", 22.29, 48.62, "c"], ["Чернігів", 31.29, 51.5, "c"], ["Вінниця", 28.47, 49.23, "c"],
        ["с. Грем’яч (крайня пн.)", 33.42, 52.38, "x"], ["мис Сарич (крайня пд.)", 33.77, 44.39, "x"], ["с. Соломонове (крайня зх.)", 22.15, 48.42, "x"], ["крайня сх. точка", 40.23, 49.25, "x"]
      ]
    }
  };

  // ------------------------------------------------------------- Умовні знаки
  const STAMPS = {
    city: { name: "Місто", draw: (ctx, r, color) => { circle(ctx, 0, 0, r * 0.55, "#fff", color, r * 0.22); circle(ctx, 0, 0, r * 0.2, color); } },
    capital: { name: "Столиця", draw: (ctx, r, color) => { circle(ctx, 0, 0, r * 0.7, "#fff", color, r * 0.18); star(ctx, r * 0.5, color); } },
    peak: { name: "Вершина", draw: (ctx, r, color) => { triangle(ctx, r, color); } },
    volcano: {
      name: "Вулкан",
      draw: (ctx, r) => {
        triangle(ctx, r, "#5b3a1e");
        ctx.strokeStyle = "#e0301e";
        ctx.lineWidth = r * 0.16;
        ctx.lineCap = "round";
        [[-0.45, -1.3], [0, -1.45], [0.45, -1.3]].forEach(([dx, dy]) => {
          ctx.beginPath();
          ctx.moveTo(dx * 0.4 * r, -0.62 * r);
          ctx.lineTo(dx * r, dy * r);
          ctx.stroke();
        });
      }
    },
    pin: {
      name: "Позначка",
      draw: (ctx, r, color) => {
        ctx.beginPath();
        ctx.moveTo(0, r * 0.95);
        ctx.bezierCurveTo(-r * 0.9, -r * 0.1, -r * 0.7, -r * 1.25, 0, -r * 1.25);
        ctx.bezierCurveTo(r * 0.7, -r * 1.25, r * 0.9, -r * 0.1, 0, r * 0.95);
        ctx.fillStyle = color;
        ctx.fill();
        circle(ctx, 0, -r * 0.45, r * 0.3, "#fff");
      }
    },
    num: { name: "Номер", draw: (ctx, r, color, label = "1") => {
      circle(ctx, 0, 0, r * 0.8, color, "#fff", r * 0.12);
      ctx.fillStyle = "#fff";
      ctx.font = `700 ${r * (label.length > 1 ? 0.85 : 1.05)}px system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 0, r * 0.05);
    } },
    coal: { name: "Кам’яне вугілля", draw: (ctx, r) => { ctx.fillStyle = "#111"; ctx.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1); } },
    oil: {
      name: "Нафта",
      draw: (ctx, r) => {
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.85);
        ctx.bezierCurveTo(r * 0.25, -r * 0.4, r * 0.65, 0, r * 0.65, r * 0.25);
        ctx.arc(0, r * 0.25, r * 0.65, 0, Math.PI);
        ctx.bezierCurveTo(-r * 0.65, 0, -r * 0.25, -r * 0.4, 0, -r * 0.85);
        ctx.fillStyle = "#111";
        ctx.fill();
      }
    },
    gas: {
      name: "Природний газ",
      draw: (ctx, r) => {
        circle(ctx, 0, 0, r * 0.6, "#fff", "#1f5ea8", r * 0.2);
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.6, -Math.PI / 2, Math.PI / 2);
        ctx.fillStyle = "#1f5ea8";
        ctx.fill();
      }
    },
    ore: {
      name: "Залізні руди",
      draw: (ctx, r) => {
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.75);
        ctx.lineTo(r * 0.6, 0);
        ctx.lineTo(0, r * 0.75);
        ctx.lineTo(-r * 0.6, 0);
        ctx.closePath();
        ctx.fillStyle = "#b3261e";
        ctx.fill();
        ctx.strokeStyle = "#111";
        ctx.lineWidth = r * 0.12;
        ctx.stroke();
      }
    },
    gold: { name: "Золото", draw: (ctx, r) => { circle(ctx, 0, 0, r * 0.62, "#f2c230", "#8a6a00", r * 0.14); } },
    waterfall: {
      name: "Водоспад",
      draw: (ctx, r) => {
        ctx.strokeStyle = "#1f6fb2";
        ctx.lineWidth = r * 0.22;
        ctx.lineCap = "round";
        [-0.4, 0, 0.4].forEach((dx) => {
          ctx.beginPath();
          ctx.moveTo(dx * r, -r * 0.7);
          ctx.lineTo(dx * r, r * 0.7);
          ctx.stroke();
        });
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, -r * 0.7);
        ctx.lineTo(r * 0.8, -r * 0.7);
        ctx.stroke();
      }
    }
  };
  function circle(ctx, x, y, r, fill, stroke, width) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
  function star(ctx, r, color) {
    ctx.beginPath();
    for (let k = 0; k < 10; k += 1) {
      const radius = k % 2 ? r * 0.42 : r;
      const angle = -Math.PI / 2 + k * Math.PI / 5;
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  function triangle(ctx, r, color) {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.75);
    ctx.lineTo(r * 0.75, r * 0.55);
    ctx.lineTo(-r * 0.75, r * 0.55);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  const COLORS = [
    ["#d62828", "Червоний"], ["#1f5ea8", "Синій"], ["#2a9d8f", "Бірюзовий"], ["#2b9348", "Зелений"],
    ["#e9a100", "Жовтий"], ["#8a5a2b", "Коричневий"], ["#7b2cbf", "Фіолетовий"], ["#111111", "Чорний"]
  ];
  const SIZES = [[2, "Тонка"], [4, "Середня"], [8, "Товста"]];

  // --------------------------------------------------------------------- Дані
  const decode = (text, scale) => (text ? text.split(";").map((part) => {
    const numbers = part.split(",");
    const points = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      x += Number(numbers[i]);
      y += Number(numbers[i + 1]);
      points.push([x / scale, y / scale]);
    }
    return points;
  }) : []);

  boot("контурні карти", () => {
    const data = window.GEO_DATA;
    const canvas = byId("outline-canvas");
    const stage = byId("outline-stage");
    const card = byId("outline-card");
    const mapSelect = byId("outline-map");
    if (!data || !canvas || !stage || !mapSelect) return;
    const ctx = canvas.getContext("2d");
    const baseCanvas = document.createElement("canvas");
    const decoded = {};
    const layerData = (detail) => {
      const key = detail || "world";
      if (!decoded[key]) {
        const source = detail ? data.detail[detail] : data;
        decoded[key] = {
          clip: detail ? source.bbox : null,
          land: decode(source.land, data.scale),
          lakes: decode(source.lakes, data.scale),
          rivers: decode(source.rivers, data.scale),
          borders: decode(source.borders, data.scale)
        };
      }
      return decoded[key];
    };

    // ---------------------------------------------------- Побудова основи карти
    const W = 1000;
    const buildBase = (map) => {
      const H = W / map.aspect;
      const hw = map.half;
      const hh = hw / map.aspect;
      const [ox, oy] = map.offset || [0, 0];
      const project = (lon, lat) => {
        const [x, y] = map.projection(lon, lat);
        return [(x - ox + hw) / (2 * hw) * W, (oy + hh - y) / (2 * hh) * H];
      };
      const layers = layerData(map.detail);
      const visible = (points) => {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        points.forEach(([x, y]) => {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        });
        return x1 > -W * 0.05 && x0 < W * 1.05 && y1 > -H * 0.05 && y0 < H * 1.05;
      };
      // Штучні ребра (шов 180°, полюс, межа вирізаного фрагмента) не обводимо.
      const clip = layers.clip;
      const artificial = (a, b) => (Math.abs(a[0]) > 179.99 && Math.abs(b[0]) > 179.99)
        || (a[1] < -89.99 && b[1] < -89.99)
        || (clip && ((Math.abs(a[0] - clip[0]) < 1e-6 && Math.abs(b[0] - clip[0]) < 1e-6)
          || (Math.abs(a[0] - clip[2]) < 1e-6 && Math.abs(b[0] - clip[2]) < 1e-6)
          || (Math.abs(a[1] - clip[1]) < 1e-6 && Math.abs(b[1] - clip[1]) < 1e-6)
          || (Math.abs(a[1] - clip[3]) < 1e-6 && Math.abs(b[1] - clip[3]) < 1e-6)));
      const addPolygons = (rings, fillPath, strokePath) => {
        rings.forEach((ring) => {
          const points = ring.map(([lon, lat]) => project(lon, lat));
          if (!visible(points)) return;
          points.forEach(([x, y], k) => (k ? fillPath.lineTo(x, y) : fillPath.moveTo(x, y)));
          fillPath.closePath();
          let pen = false;
          for (let k = 1; k < ring.length; k += 1) {
            if (artificial(ring[k - 1], ring[k])) {
              pen = false;
              continue;
            }
            if (!pen) strokePath.moveTo(points[k - 1][0], points[k - 1][1]);
            strokePath.lineTo(points[k][0], points[k][1]);
            pen = true;
          }
        });
      };
      const addLines = (lines, path) => {
        lines.forEach((line) => {
          const points = line.map(([lon, lat]) => project(lon, lat));
          if (!visible(points)) return;
          points.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
        });
      };
      const land = new Path2D();
      const coast = new Path2D();
      const lakes = new Path2D();
      const lakeShore = new Path2D();
      const rivers = new Path2D();
      const borders = new Path2D();
      addPolygons(layers.land, land, coast);
      addPolygons(layers.lakes, lakes, lakeShore);
      addLines(layers.rivers, rivers);
      addLines(layers.borders, borders);

      // Градусна сітка.
      const g = map.grid;
      const sampleStep = g / 10;
      const graticule = new Path2D();
      const gridLines = [];
      for (let lon = -180; lon < 180; lon += g) {
        const points = [];
        for (let lat = -90; lat <= 90.0001; lat += sampleStep) points.push(project(lon, Math.min(90, lat)));
        if (!visible(points)) continue;
        points.forEach(([x, y], k) => (k ? graticule.lineTo(x, y) : graticule.moveTo(x, y)));
        gridLines.push({ kind: "lon", value: lon, points });
      }
      for (let lat = -90 + g; lat < 90; lat += g) {
        if (Math.abs(lat) > 85) continue;
        const points = [];
        for (let lon = -180; lon <= 180.0001; lon += sampleStep) points.push(project(lon, lat));
        if (!visible(points)) continue;
        points.forEach(([x, y], k) => (k ? graticule.lineTo(x, y) : graticule.moveTo(x, y)));
        gridLines.push({ kind: "lat", value: lat, points });
      }
      const parallel = (lat) => {
        const path = new Path2D();
        for (let lon = -180, k = 0; lon <= 180.0001; lon += 0.5, k += 1) {
          const [x, y] = project(lon, lat);
          if (k) path.lineTo(x, y);
          else path.moveTo(x, y);
        }
        return path;
      };
      const equator = parallel(0);
      const special = new Path2D();
      [23.44, -23.44, 66.56, -66.56].forEach((lat) => special.addPath(parallel(lat)));
      const answers = map.answers.map(([name, lon, lat, type]) => {
        const [x, y] = project(lon, lat);
        return { name, x, y, type };
      });
      return { W, H, land, coast, lakes, lakeShore, rivers, borders, graticule, gridLines, equator, special, answers };
    };

    // ------------------------------------------------------------------ Стан
    const loadObjects = (key) => {
      try {
        const saved = JSON.parse(localStorage.getItem(`kontur:${key}`) || "[]");
        return Array.isArray(saved) ? saved : [];
      } catch (error) {
        return [];
      }
    };
    const state = {
      key: mapSelect.value,
      base: null,
      objects: [],
      undo: [],
      redo: [],
      tool: "pen",
      color: COLORS[0][0],
      size: 4,
      stamp: "city",
      view: { zoom: 1, cx: 0, cy: 0 },
      css: { w: 0, h: 0, dpr: 1 },
      draft: null,
      baseDirty: true
    };
    const layerInputs = {
      grid: byId("layer-grid"),
      water: byId("layer-water"),
      borders: byId("layer-borders"),
      answers: byId("layer-answers")
    };
    const shown = (name) => !layerInputs[name] || layerInputs[name].checked;

    // ------------------------------------------------------- Перетворення виду
    const frameFor = (w, h, view) => {
      const s = w / state.base.W * view.zoom;
      return { s, tx: w / 2 - view.cx * s, ty: h / 2 - view.cy * s, w, h };
    };
    const frame = () => frameFor(state.css.w, state.css.h, state.view);
    const clampView = () => {
      const { W: bw, H: bh } = state.base;
      const v = state.view;
      v.zoom = clamp(v.zoom, 1, 12);
      const halfW = bw / 2 / v.zoom;
      const halfH = bh / 2 / v.zoom;
      v.cx = clamp(v.cx, halfW, bw - halfW);
      v.cy = clamp(v.cy, halfH, bh - halfH);
    };
    const toMap = (sx, sy) => {
      const f = frame();
      return [(sx - f.tx) / f.s, (sy - f.ty) / f.s];
    };

    // -------------------------------------------------------------- Малювання
    const paintBase = (target, f, ratio) => {
      const b = state.base;
      target.save();
      target.setTransform(ratio, 0, 0, ratio, 0, 0);
      target.clearRect(0, 0, f.w, f.h);
      target.setTransform(ratio * f.s, 0, 0, ratio * f.s, ratio * f.tx, ratio * f.ty);
      const px = 1 / f.s;
      target.fillStyle = "#dcedf6";
      target.fillRect(0, 0, b.W, b.H);
      target.fillStyle = "#fffdf6";
      target.fill(b.land, "evenodd");
      if (shown("water")) {
        target.fillStyle = "#dcedf6";
        target.fill(b.lakes, "evenodd");
        target.strokeStyle = "#4b8fbf";
        target.lineWidth = 0.7 * px;
        target.stroke(b.lakeShore);
        target.strokeStyle = "#3f8dc6";
        target.lineWidth = 0.9 * px;
        target.lineJoin = "round";
        target.stroke(b.rivers);
      }
      if (shown("borders")) {
        target.strokeStyle = "#b0417a";
        target.lineWidth = 0.9 * px;
        target.setLineDash([4 * px, 2.5 * px]);
        target.stroke(b.borders);
        target.setLineDash([]);
      }
      if (shown("grid")) {
        target.strokeStyle = "rgba(60,120,160,.45)";
        target.lineWidth = 0.6 * px;
        target.stroke(b.graticule);
        target.strokeStyle = "rgba(40,90,130,.8)";
        target.lineWidth = 1.1 * px;
        target.stroke(b.equator);
        target.setLineDash([5 * px, 4 * px]);
        target.lineWidth = 0.8 * px;
        target.stroke(b.special);
        target.setLineDash([]);
      }
      target.strokeStyle = "#2c5a78";
      target.lineWidth = 1 * px;
      target.lineJoin = "round";
      target.stroke(b.coast);
      // Рамка карти.
      target.strokeStyle = "#24332a";
      target.lineWidth = 2 * px;
      target.strokeRect(0, 0, b.W, b.H);
      target.restore();
      if (shown("grid")) paintGridLabels(target, f, ratio);
    };
    const gridLabel = (kind, value) => {
      if (value === 0) return kind === "lat" ? "0°" : "0°";
      const abs = Math.abs(value);
      if (kind === "lat") return `${abs}° ${value > 0 ? "пн" : "пд"}`;
      if (abs === 180) return "180°";
      return `${abs}° ${value > 0 ? "сх" : "зх"}`;
    };
    const paintGridLabels = (target, f, ratio) => {
      target.save();
      target.setTransform(ratio, 0, 0, ratio, 0, 0);
      target.font = "600 10px system-ui";
      target.lineWidth = 3;
      target.strokeStyle = "rgba(255,255,255,.85)";
      target.fillStyle = "#2c5a78";
      const pad = 4;
      const used = [];
      state.base.gridLines.forEach((line) => {
        let best = null;
        line.points.forEach(([mx, my]) => {
          const x = mx * f.s + f.tx;
          const y = my * f.s + f.ty;
          if (x < pad || y < pad || x > f.w - pad || y > f.h - pad) return;
          if (line.kind === "lon" ? (!best || y > best[1]) : (!best || x < best[0])) best = [x, y];
        });
        if (!best) return;
        // Підписуємо лише там, де лінія виходить до краю рамки.
        const edge = Math.min(best[0], best[1], f.w - best[0], f.h - best[1]);
        if (edge > 40) return;
        const text = gridLabel(line.kind, line.value);
        const width = target.measureText(text).width;
        let [x, y] = best;
        if (line.kind === "lon") {
          target.textAlign = "center";
          x = clamp(x, width / 2 + 3, f.w - width / 2 - 3);
          y = Math.min(y, f.h - 6);
          y -= 2;
        } else {
          target.textAlign = "left";
          x = Math.max(x, 4) + 2;
          y -= 3;
        }
        if (used.some(([ux, uy]) => Math.abs(ux - x) < width && Math.abs(uy - y) < 11)) return;
        used.push([x, y]);
        target.strokeText(text, x, y);
        target.fillText(text, x, y);
      });
      target.restore();
    };

    const drawArrowHead = (target, a, b, size) => {
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      target.beginPath();
      target.moveTo(b[0], b[1]);
      target.lineTo(b[0] - size * Math.cos(angle - 0.45), b[1] - size * Math.sin(angle - 0.45));
      target.lineTo(b[0] - size * Math.cos(angle + 0.45), b[1] - size * Math.sin(angle + 0.45));
      target.closePath();
      target.fill();
    };
    const drawObject = (target, o) => {
      target.save();
      target.strokeStyle = o.color;
      target.fillStyle = o.color;
      target.lineWidth = o.w;
      target.lineCap = "round";
      target.lineJoin = "round";
      if (o.type === "pen" || o.type === "area") {
        if (o.points.length === 1) {
          target.beginPath();
          target.arc(o.points[0][0], o.points[0][1], o.w / 2, 0, Math.PI * 2);
          target.fill();
        } else {
          target.beginPath();
          o.points.forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
          if (o.type === "area") {
            target.closePath();
            target.globalAlpha = 0.3;
            target.fill();
            target.globalAlpha = 1;
          }
          target.stroke();
        }
      } else if (o.type === "line" || o.type === "arrow") {
        const size = o.head || o.w * 4;
        const [a, b] = [o.a, o.b];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const end = o.type === "arrow" && length > size ? [b[0] - (b[0] - a[0]) / length * size * 0.6, b[1] - (b[1] - a[1]) / length * size * 0.6] : b;
        target.beginPath();
        target.moveTo(a[0], a[1]);
        target.lineTo(end[0], end[1]);
        target.stroke();
        if (o.type === "arrow") drawArrowHead(target, a, b, size);
      } else if (o.type === "stamp") {
        target.translate(o.x, o.y);
        const stamp = STAMPS[o.symbol] || STAMPS.pin;
        target.shadowColor = "rgba(255,255,255,.95)";
        target.shadowBlur = 4;
        stamp.draw(target, o.r, o.color, o.label);
      } else if (o.type === "text") {
        target.font = `600 ${o.size}px system-ui, sans-serif`;
        target.textAlign = "center";
        target.textBaseline = "middle";
        target.lineWidth = o.size * 0.28;
        target.strokeStyle = "rgba(255,255,255,.92)";
        target.strokeText(o.text, o.x, o.y);
        target.fillText(o.text, o.x, o.y);
      }
      target.restore();
    };
    const paintObjects = (target, f, ratio) => {
      target.save();
      target.setTransform(ratio * f.s, 0, 0, ratio * f.s, ratio * f.tx, ratio * f.ty);
      state.objects.forEach((o) => drawObject(target, o));
      if (state.draft) drawObject(target, state.draft);
      target.restore();
    };
    const paintAnswers = (target, f, ratio) => {
      target.save();
      target.setTransform(ratio, 0, 0, ratio, 0, 0);
      const fontScale = clamp(Math.sqrt(f.s * state.base.W / 700), 0.85, 1.5);
      state.base.answers.forEach(({ name, x: mx, y: my, type }) => {
        const x = mx * f.s + f.tx;
        const y = my * f.s + f.ty;
        if (x < -40 || y < -20 || x > f.w + 40 || y > f.h + 20) return;
        const size = 11 * fontScale;
        let labelY = y;
        let align = "center";
        let labelX = x;
        target.save();
        target.translate(x, y);
        if (type === "p" || type === "v") {
          STAMPS[type === "p" ? "peak" : "volcano"].draw(target, 6 * fontScale, "#6b3a12");
          labelX = x + 7 * fontScale;
          labelY = y - 2;
          align = "left";
        } else if (type === "c" || type === "k") {
          STAMPS[type === "k" ? "capital" : "city"].draw(target, 6 * fontScale, "#b3261e");
          labelX = x + 8 * fontScale;
          align = "left";
        } else if (type === "x") {
          circle(target, 0, 0, 3.2 * fontScale, "#b3261e", "#fff", 1.2);
          labelX = x + 6 * fontScale;
          align = "left";
        }
        target.restore();
        const water = type === "w" || type === "i" || type === "l";
        target.font = `${water || type === "r" ? "italic " : ""}${type === "w" ? 600 : 600} ${type === "w" ? size * 1.05 : size}px system-ui, sans-serif`;
        target.textAlign = align;
        target.textBaseline = "middle";
        target.lineWidth = 3;
        target.strokeStyle = "rgba(255,255,255,.9)";
        target.fillStyle = water ? "#1a5f99" : type === "r" ? "#7a4a1d" : "#5a1612";
        target.strokeText(name, labelX, labelY);
        target.fillText(name, labelX, labelY);
      });
      target.restore();
    };
    let raf = 0;
    const render = () => {
      raf = 0;
      if (!state.base || !state.css.w) return;
      const { dpr } = state.css;
      const f = frame();
      if (state.baseDirty) {
        paintBase(baseCanvas.getContext("2d"), f, dpr);
        state.baseDirty = false;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(baseCanvas, 0, 0);
      paintObjects(ctx, f, dpr);
      if (shown("answers")) paintAnswers(ctx, f, dpr);
    };
    const schedule = (baseToo = false) => {
      if (baseToo) state.baseDirty = true;
      if (!raf) raf = requestAnimationFrame(render);
    };

    // --------------------------------------------------------------- Розміри
    const resize = () => {
      if (!state.base) return;
      const aspect = state.base.W / state.base.H;
      const available = stage.clientWidth;
      if (!available) return;
      let w = available;
      if (card.classList.contains("is-fullscreen")) {
        const maxH = Math.max(200, window.innerHeight - stage.getBoundingClientRect().top - 12);
        w = Math.min(available, maxH * aspect);
      } else if (window.innerWidth > 700) {
        // На великих екранах карта не вища за вікно.
        w = Math.min(available, Math.max(320, window.innerHeight * 0.82) * aspect);
      }
      w = Math.floor(w);
      const h = Math.round(w / aspect);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (w === state.css.w && h === state.css.h && dpr === state.css.dpr) return;
      state.css = { w, h, dpr };
      canvas.width = baseCanvas.width = Math.round(w * dpr);
      canvas.height = baseCanvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      schedule(true);
    };
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(stage);
    window.addEventListener("resize", resize);

    // -------------------------------------------------------------- Історія
    const persist = () => {
      try {
        localStorage.setItem(`kontur:${state.key}`, JSON.stringify(state.objects));
      } catch (error) {
        // Сховище недоступне — малюнок залишиться до перезавантаження сторінки.
      }
      byId("outline-undo").disabled = !state.undo.length;
      byId("outline-redo").disabled = !state.redo.length;
    };
    const checkpoint = () => {
      state.undo.push(JSON.stringify(state.objects));
      if (state.undo.length > 80) state.undo.shift();
      state.redo = [];
    };
    const commit = (object) => {
      checkpoint();
      state.objects.push(object);
      persist();
      schedule();
    };
    const restore = (from, to) => {
      if (!from.length) return;
      to.push(JSON.stringify(state.objects));
      state.objects = JSON.parse(from.pop());
      persist();
      schedule();
    };

    // ---------------------------------------------------------------- Карта
    const selectMap = (key) => {
      const map = MAPS[key] || MAPS.africa;
      state.key = MAPS[key] ? key : "africa";
      state.base = buildBase(map);
      state.objects = loadObjects(state.key);
      state.undo = [];
      state.redo = [];
      state.view = { zoom: 1, cx: state.base.W / 2, cy: state.base.H / 2 };
      state.css.w = 0;
      const tasks = byId("outline-tasks");
      if (tasks) {
        tasks.replaceChildren(...map.tasks.map((text) => {
          const li = document.createElement("li");
          li.textContent = text;
          return li;
        }));
      }
      const title = byId("outline-title");
      if (title) title.textContent = `Завдання: ${map.title}`;
      persist();
      resize();
      schedule(true);
    };

    // ---------------------------------------------------------- Інструменти
    const toolButtons = [...document.querySelectorAll("#outline-tools [data-tool]")];
    const stampBox = byId("outline-stamps");
    const sizeBox = byId("outline-sizes");
    const colorBox = byId("outline-colors");
    const hint = byId("outline-hint");
    const HINTS = {
      pan: "Перетягуй карту. Масштаб — кнопками +/−, коліщатком миші або двома пальцями.",
      pen: "Малюй вільну лінію: річки, кордони, маршрути.",
      line: "Проведи пряму лінію: екватор, меридіан, маршрут.",
      arrow: "Стрілка: напрямок течії, вітру або переміщення. Теплі течії — червоні, холодні — сині.",
      area: "Обведи область — її буде зафарбовано напівпрозорим кольором (пустелі, природні зони).",
      stamp: "Обери знак і торкнися карти, щоб поставити його.",
      text: "Торкнися карти й введи підпис.",
      eraser: "Проведи по об’єкту, щоб стерти його."
    };
    const setTool = (tool) => {
      state.tool = tool;
      toolButtons.forEach((button) => {
        const active = button.dataset.tool === tool;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      if (stampBox) stampBox.hidden = tool !== "stamp";
      canvas.dataset.tool = tool;
      if (hint) hint.textContent = HINTS[tool] || "";
    };
    toolButtons.forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));

    const makeChoice = (container, items, current, onPick, render) => {
      if (!container) return;
      container.replaceChildren();
      items.forEach(([value, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "choice";
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", String(value === current));
        render(button, value);
        button.addEventListener("click", () => {
          container.querySelectorAll(".choice").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
          onPick(value);
        });
        container.append(button);
      });
    };
    const stampIcon = (symbol, size = 30) => {
      const icon = document.createElement("canvas");
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      icon.width = icon.height = size * ratio;
      icon.style.width = icon.style.height = `${size}px`;
      const ictx = icon.getContext("2d");
      ictx.setTransform(ratio, 0, 0, ratio, size / 2 * ratio, size / 2 * ratio);
      STAMPS[symbol].draw(ictx, size * 0.36, state.color, "1");
      return icon;
    };
    const refreshStamps = () => makeChoice(stampBox, Object.entries(STAMPS).map(([key, s]) => [key, s.name]), state.stamp, (value) => { state.stamp = value; }, (button, value) => {
      button.classList.add("choice-stamp");
      button.append(stampIcon(value));
    });
    makeChoice(colorBox, COLORS, state.color, (value) => {
      state.color = value;
      refreshStamps();
    }, (button, value) => {
      button.classList.add("choice-color");
      button.style.setProperty("--swatch", value);
    });
    makeChoice(sizeBox, SIZES, state.size, (value) => { state.size = value; }, (button, value) => {
      button.classList.add("choice-size");
      const dot = document.createElement("span");
      dot.style.width = dot.style.height = `${value + 2}px`;
      button.append(dot);
    });
    refreshStamps();

    // Легенда знаків.
    const legend = byId("outline-legend");
    if (legend) {
      Object.entries(STAMPS).forEach(([key, s]) => {
        const item = document.createElement("div");
        item.className = "legend-item";
        const label = document.createElement("span");
        label.textContent = s.name;
        item.append(stampIcon(key, 26), label);
        legend.append(item);
      });
      [["#d62828", "Тепла течія"], ["#1f5ea8", "Холодна течія"]].forEach(([color, name]) => {
        const item = document.createElement("div");
        item.className = "legend-item";
        const arrow = document.createElement("span");
        arrow.className = "legend-arrow";
        arrow.style.color = color;
        arrow.textContent = "⟶";
        const label = document.createElement("span");
        label.textContent = name;
        item.append(arrow, label);
        legend.append(item);
      });
    }

    // --------------------------------------------------------------- Введення
    const pointers = new Map();
    let gesture = null;
    const localPoint = (event) => {
      const rect = canvas.getBoundingClientRect();
      return [event.clientX - rect.left, event.clientY - rect.top];
    };
    const distanceToSegment = (p, a, b) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const length = dx * dx + dy * dy;
      const t = length ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length, 0, 1) : 0;
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    const hits = (o, p, tolerance) => {
      if (o.type === "pen" || o.type === "area") {
        if (o.points.length === 1) return Math.hypot(p[0] - o.points[0][0], p[1] - o.points[0][1]) < tolerance + o.w;
        for (let k = 1; k < o.points.length; k += 1) if (distanceToSegment(p, o.points[k - 1], o.points[k]) < tolerance + o.w / 2) return true;
        return false;
      }
      if (o.type === "line" || o.type === "arrow") return distanceToSegment(p, o.a, o.b) < tolerance + o.w / 2;
      if (o.type === "stamp") return Math.hypot(p[0] - o.x, p[1] - o.y) < tolerance + o.r;
      if (o.type === "text") {
        ctx.font = `600 ${o.size}px system-ui, sans-serif`;
        const half = ctx.measureText(o.text).width / 2;
        return Math.abs(p[0] - o.x) < half + tolerance && Math.abs(p[1] - o.y) < o.size / 2 + tolerance;
      }
      return false;
    };
    const eraseAt = (p) => {
      const tolerance = 10 / frame().s;
      for (let k = state.objects.length - 1; k >= 0; k -= 1) {
        if (hits(state.objects[k], p, tolerance)) {
          if (!gesture.changed) {
            checkpoint();
            gesture.changed = true;
          }
          state.objects.splice(k, 1);
          schedule();
          return;
        }
      }
    };
    const nextNumber = () => String(state.objects.filter((o) => o.type === "stamp" && o.symbol === "num").length + 1);
    const startTool = (sx, sy) => {
      const p = toMap(sx, sy);
      const s = frame().s;
      const w = state.size / s;
      const color = state.color;
      switch (state.tool) {
        case "pen":
        case "area":
          state.draft = { type: state.tool, color, w, points: [p] };
          return { type: "draw" };
        case "line":
        case "arrow":
          state.draft = { type: state.tool, color, w, a: p, b: p, head: (state.size * 2.5 + 8) / s };
          return { type: "draw" };
        case "stamp":
          state.draft = { type: "stamp", symbol: state.stamp, color, x: p[0], y: p[1], r: (10 + state.size) / s, label: state.stamp === "num" ? nextNumber() : undefined };
          return { type: "draw" };
        case "text":
          return { type: "text", start: [sx, sy] };
        case "eraser": {
          const g = { type: "erase", changed: false };
          gesture = g;
          eraseAt(p);
          return g;
        }
        default:
          return { type: "pan", start: [sx, sy], view: { ...state.view } };
      }
    };
    const moveTool = (sx, sy) => {
      const p = toMap(sx, sy);
      const d = state.draft;
      if (gesture.type === "erase") eraseAt(p);
      else if (gesture.type === "pan") {
        const s = frame().s;
        state.view.cx = gesture.view.cx - (sx - gesture.start[0]) / s;
        state.view.cy = gesture.view.cy - (sy - gesture.start[1]) / s;
        clampView();
        schedule(true);
      } else if (d) {
        if (d.type === "pen" || d.type === "area") {
          const last = d.points[d.points.length - 1];
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) * frame().s > 1.5) d.points.push(p);
        } else if (d.type === "line" || d.type === "arrow") d.b = p;
        else if (d.type === "stamp") {
          d.x = p[0];
          d.y = p[1];
        }
        schedule();
      }
    };
    const finishTool = (sx, sy) => {
      if (gesture.type === "draw" && state.draft) {
        const d = state.draft;
        state.draft = null;
        const tooShort = (d.type === "line" || d.type === "arrow") && Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * frame().s < 4;
        if (d.type === "area" && d.points.length < 3) d.type = "pen";
        if (!tooShort) commit(d);
        else schedule();
      } else if (gesture.type === "erase" && gesture.changed) persist();
      else if (gesture.type === "text") openTextEntry(sx, sy);
    };

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button > 0 && event.pointerType === "mouse" && event.button !== 1) return;
      canvas.setPointerCapture(event.pointerId);
      const point = localPoint(event);
      pointers.set(event.pointerId, point);
      closeTextEntry();
      if (pointers.size === 2) {
        state.draft = null;
        const [a, b] = [...pointers.values()];
        gesture = {
          type: "pinch",
          distance: Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
          mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          view: { ...state.view }
        };
        schedule();
        return;
      }
      if (pointers.size > 2) return;
      if (event.button === 1) gesture = { type: "pan", start: point, view: { ...state.view } };
      else gesture = startTool(point[0], point[1]);
      schedule();
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!pointers.has(event.pointerId) || !gesture) return;
      const point = localPoint(event);
      pointers.set(event.pointerId, point);
      if (gesture.type === "pinch") {
        if (pointers.size < 2) return;
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const startFrame = frameFor(state.css.w, state.css.h, gesture.view);
        const anchor = [(gesture.mid[0] - startFrame.tx) / startFrame.s, (gesture.mid[1] - startFrame.ty) / startFrame.s];
        state.view.zoom = clamp(gesture.view.zoom * distance / gesture.distance, 1, 12);
        const s = state.css.w / state.base.W * state.view.zoom;
        state.view.cx = anchor[0] - (mid[0] - state.css.w / 2) / s;
        state.view.cy = anchor[1] - (mid[1] - state.css.h / 2) / s;
        clampView();
        schedule(true);
        return;
      }
      moveTool(point[0], point[1]);
    });
    const release = (event) => {
      if (!pointers.has(event.pointerId)) return;
      const point = pointers.get(event.pointerId);
      pointers.delete(event.pointerId);
      if (!gesture) return;
      if (gesture.type === "pinch") {
        if (!pointers.size) gesture = null;
        else gesture = { type: "idle" };
        return;
      }
      if (event.type === "pointercancel") {
        state.draft = null;
        schedule();
      } else if (gesture.type !== "idle") finishTool(point[0], point[1]);
      if (!pointers.size) gesture = null;
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const [sx, sy] = localPoint(event);
      zoomAt(sx, sy, Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0018)));
    }, { passive: false });
    const zoomAt = (sx, sy, factor) => {
      const anchor = toMap(sx, sy);
      state.view.zoom = clamp(state.view.zoom * factor, 1, 12);
      const s = state.css.w / state.base.W * state.view.zoom;
      state.view.cx = anchor[0] - (sx - state.css.w / 2) / s;
      state.view.cy = anchor[1] - (sy - state.css.h / 2) / s;
      clampView();
      schedule(true);
    };
    document.querySelectorAll("[data-zoom]").forEach((button) => button.addEventListener("click", () => {
      const mode = button.dataset.zoom;
      if (mode === "reset") {
        state.view = { zoom: 1, cx: state.base.W / 2, cy: state.base.H / 2 };
        schedule(true);
      } else zoomAt(state.css.w / 2, state.css.h / 2, mode === "in" ? 1.5 : 1 / 1.5);
    }));

    // Підписи.
    const textForm = byId("outline-text");
    const textInput = byId("outline-text-input");
    let textAnchor = null;
    function openTextEntry(sx, sy) {
      if (!textForm || !textInput) return;
      textAnchor = { map: toMap(sx, sy), s: frame().s };
      textForm.hidden = false;
      textForm.style.left = `${clamp(sx - 110, 4, Math.max(4, state.css.w - 224))}px`;
      textForm.style.top = `${clamp(sy - 22, 4, Math.max(4, state.css.h - 48))}px`;
      textInput.value = "";
      textInput.focus({ preventScroll: true });
    }
    function closeTextEntry() {
      if (textForm) textForm.hidden = true;
      textAnchor = null;
    }
    if (textForm) {
      textForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const text = textInput.value.trim();
        if (text && textAnchor) {
          const size = { 2: 12, 4: 15, 8: 20 }[state.size] || 15;
          commit({ type: "text", text: text.slice(0, 80), color: state.color, x: textAnchor.map[0], y: textAnchor.map[1], size: size / textAnchor.s });
        }
        closeTextEntry();
      });
      textInput.addEventListener("keydown", (event) => { if (event.key === "Escape") closeTextEntry(); });
    }

    // Кнопки дій.
    const on = (id, handler) => {
      const element = byId(id);
      if (element) element.addEventListener("click", handler);
    };
    on("outline-undo", () => restore(state.undo, state.redo));
    on("outline-redo", () => restore(state.redo, state.undo));
    on("outline-clear", () => {
      if (!state.objects.length) return;
      if (!window.confirm("Стерти всі позначки на цій карті?")) return;
      checkpoint();
      state.objects = [];
      persist();
      schedule();
    });
    on("outline-save", () => {
      const width = 2000;
      const map = MAPS[state.key];
      const headerH = 90;
      const mapH = Math.round(width / (state.base.W / state.base.H));
      const out = document.createElement("canvas");
      out.width = width;
      out.height = mapH + headerH;
      const octx = out.getContext("2d");
      octx.fillStyle = "#fff";
      octx.fillRect(0, 0, out.width, out.height);
      octx.fillStyle = "#24332a";
      octx.font = "700 40px system-ui, sans-serif";
      octx.textBaseline = "middle";
      octx.fillText(`Контурна карта: ${map.title}`, 24, headerH / 2);
      octx.font = "26px system-ui, sans-serif";
      octx.textAlign = "right";
      octx.fillText("Учень(-иця): ____________________", width - 24, headerH / 2);
      octx.textAlign = "left";
      const exportView = { zoom: 1, cx: state.base.W / 2, cy: state.base.H / 2 };
      const f = frameFor(width, mapH, exportView);
      const mapCanvas = document.createElement("canvas");
      mapCanvas.width = width;
      mapCanvas.height = mapH;
      const mctx = mapCanvas.getContext("2d");
      paintBase(mctx, f, 1);
      paintObjects(mctx, f, 1);
      if (shown("answers")) paintAnswers(mctx, f, 1);
      octx.drawImage(mapCanvas, 0, headerH);
      out.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `kontur-${state.key}.png`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, "image/png");
    });
    on("outline-fullscreen", () => {
      const active = card.classList.toggle("is-fullscreen");
      document.body.classList.toggle("no-scroll", active);
      const button = byId("outline-fullscreen");
      button.setAttribute("aria-pressed", String(active));
      button.title = active ? "Вийти з повноекранного режиму" : "На весь екран";
      state.css.w = 0;
      resize();
    });
    document.addEventListener("keydown", (event) => {
      if (!card.closest(".panel.active")) return;
      if (event.key === "Escape" && card.classList.contains("is-fullscreen")) byId("outline-fullscreen").click();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && document.activeElement !== textInput) {
        event.preventDefault();
        if (event.shiftKey) restore(state.redo, state.undo);
        else restore(state.undo, state.redo);
      }
    });

    Object.values(layerInputs).filter(Boolean).forEach((input) => input.addEventListener("change", () => schedule(true)));
    mapSelect.addEventListener("change", () => selectMap(mapSelect.value));
    document.addEventListener("topo:panel", (event) => {
      if (event.detail === "outline") {
        state.css.w = 0;
        resize();
      }
    });
    setTool("pen");
    selectMap(mapSelect.value);
  });
})();
