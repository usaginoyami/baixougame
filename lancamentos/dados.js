// Jogos do calendário de lançamentos (página /lancamentos/).
// Para adicionar um jogo, copie uma linha e mude os campos:
//   data        "AAAA-MM-DD"
//   titulo      nome do jogo
//   plataformas lista: "PC", "PS5", "Xbox", "Switch", "Switch 2"
//   tag         texto da etiqueta ("Lançamento", "Acesso antecipado"...)
//   imagem      capa do jogo: URL da Steam (header/capsule) ou arquivo local
//               em lancamentos/capas/ (ex.: "capas/meu-jogo.jpg") para jogos
//               sem página na Steam. Sem imagem, a página mostra as iniciais.
//   incerto     true quando a data ainda não é firme (etiqueta amarela)
//   destaque    true em UM jogo para o aviso com contagem regressiva no topo
// Datas coletadas de calendários públicos em 06/11/2026; confira antes de publicar.

window.LANCAMENTOS_CONFIG = {
  // Para onde o botão "Seguir preço" leva: a busca da página inicial.
  linkPreco: function (titulo) {
    return "../?q=" + encodeURIComponent(titulo);
  }
};

window.LANCAMENTOS = [
  { data: "2026-11-02", titulo: "Gravhounds", plataformas: ["PC", "Xbox"], tag: "Acesso antecipado", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2440760/2432c78a467c370bcfa566baa22f0939df5219b0/header.jpg" },
  { data: "2026-11-12", titulo: "Metaphor: ReFantazio", plataformas: ["Switch 2"], tag: "Chega ao Switch 2", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2679460/header.jpg" },
  { data: "2026-11-19", titulo: "Grand Theft Auto VI", plataformas: ["PS5", "Xbox"], tag: "Lançamento", destaque: true, imagem: "capas/grand-theft-auto-vi.jpg" },

  { data: "2026-12-03", titulo: "Dragon Quest Monsters: The Withered World", plataformas: ["PC", "PS5", "Xbox", "Switch", "Switch 2"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3681610/54837fa7088e8e51dcb4852f017cd14e3e68e6c3/header.jpg" },
  { data: "2026-12-03", titulo: "Xenoblade Chronicles 3", plataformas: ["Switch 2"], tag: "Switch 2 Edition", imagem: "capas/xenoblade-chronicles-3.jpg" },

  { data: "2027-01-14", titulo: "Danganronpa 2×2", plataformas: ["PC", "PS5", "Xbox", "Switch", "Switch 2"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3751230/b70dff011b741f17a2604fe6a193431239aebd6e/capsule_616x353_2x.jpg" },
  { data: "2027-01-15", titulo: "Stranger Than Heaven", plataformas: ["PC", "PS5", "Xbox"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/4260840/3e40b76faf9a3eafb4397dd51308eb2e48ac3660/header.jpg" },
  { data: "2027-01-21", titulo: "Wandering Sword", plataformas: ["Switch", "Switch 2"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1876890/header.jpg" },
  { data: "2027-01-28", titulo: "Metroid Ravenous", plataformas: ["Switch 2"], tag: "Lançamento", imagem: "capas/metroid-ravenous.jpg" },
  { data: "2027-01-28", titulo: "Tropico 7", plataformas: ["PC", "PS5", "Xbox"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1853440/cfa41f10c2e878497d77e100f9be08224eb686b9/header.jpg" },

  { data: "2027-02-04", titulo: "Metro 2039", plataformas: ["PC", "PS5", "Xbox"], tag: "Data varia entre fontes", incerto: true, imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2590240/6998fb70f896b0f155061de0b472a8262bd06ef9/header.jpg" },
  { data: "2027-02-12", titulo: "Tomb Raider: Legacy of Atlantis", plataformas: ["PC", "PS5", "Switch 2"], tag: "Data a confirmar", incerto: true, imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3558670/d0d4229807e9bd939c2374cb94a1264aa1386398/header.jpg" },
  { data: "2027-02-18", titulo: "Persona 4 Revival", plataformas: ["PC", "PS5", "Xbox"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2963950/e83b7da1c2e9ddbed1a27038bd86e9714b2aa893/header.jpg" },
  { data: "2027-02-23", titulo: "Fable", plataformas: ["PC", "PS5", "Xbox"], tag: "Lançamento", imagem: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2769570/d2ffd7e15a91f3e5485601d3d876988ba3a859d7/header.jpg" }
];
