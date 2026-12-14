const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static("público"));

const partidas = new Map();

const PALOS = ["espadas", "bastos", "oros", "copas"];

const NOMBRES_SVG = {
  espadas: "swords",
  bastos: "clubs",
  oros: "coins",
  copas: "cups"
};

function crearMazo() {
  const mazo = [];
  for (const palo of PALOS) {
    for (const numero of [1, 2, 3, 4, 5, 6, 7, 10, 11, 12]) {
      const archivo = String(numero).padStart(2, "0");
      mazo.push({
        id: `${palo}-${numero}`,
        palo,
        numero,
        imagen: `https://raw.githubusercontent.com/gjenkins20/spanish-playing-cards-svg/main/card_${NOMBRES_SVG[palo]}_${archivo}.svg`
      });
    }
  }
  return mazo;
}

function mezclar(mazo) {
  const copia = [...mazo];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function fuerza(carta) {
  const n = carta.numero;
  const p = carta.palo;

  if (n === 1 && p === "espadas") return 14;
  if (n === 1 && p === "bastos") return 13;
  if (n === 7 && p === "espadas") return 12;
  if (n === 7 && p === "oros") return 11;
  if (n === 3) return 10;
  if (n === 2) return 9;
  if (n === 1) return 8;
  if (n === 12) return 7;
  if (n === 11) return 6;
  if (n === 10) return 5;
  if (n === 7) return 4;
  if (n === 6) return 3;
  if (n === 5) return 2;
  return 1;
}

function valorEnvido(carta) {
  return carta.numero >= 10 ? 0 : carta.numero;
}

function calcularEnvido(cartas) {
  let mejor = 0;
  for (let i = 0; i < cartas.length; i++) {
    for (let j = i + 1; j < cartas.length; j++) {
      if (cartas[i].palo === cartas[j].palo) {
        mejor = Math.max(mejor, 20 + valorEnvido(cartas[i]) + valorEnvido(cartas[j]));
      }
    }
  }
  return mejor || Math.max(0, ...cartas.map(valorEnvido));
}

function tieneFlor(cartas) {
  return cartas.length === 3 && cartas.every(c => c.palo === cartas[0].palo);
}

function calcularFlor(cartas) {
  if (!tieneFlor(cartas)) return 0;
  return 20 + cartas.reduce((total, c) => total + valorEnvido(c), 0);
}

function comprobarFinPartida(partida) {
  if (partida.puntosJugador >= partida.objetivo) {
    partida.puntosJugador = partida.objetivo;
    partida.partidaTerminada = true;
    partida.manoTerminada = true;
    partida.cantoPendiente = null;
    partida.mensaje = "¡GANASTE LA PARTIDA!";
    return true;
  }
  if (partida.puntosBot >= partida.objetivo) {
    partida.puntosBot = partida.objetivo;
    partida.partidaTerminada = true;
    partida.manoTerminada = true;
    partida.cantoPendiente = null;
    partida.mensaje = "El rival ganó la partida.";
    return true;
  }
  return false;
}

function finalizarMano(partida, ganador, puntosOtorgados = null) {
  if (partida.manoTerminada) return;

  const puntos = puntosOtorgados ?? partida.puntosTruco;
  partida.manoTerminada = true;
  partida.cantoPendiente = null;

  if (ganador === "jugador") {
    partida.puntosJugador += puntos;
    partida.mensaje = `¡Ganaste la mano! Sumás ${puntos} ${puntos === 1 ? "punto" : "puntos"}.`;
  } else {
    partida.puntosBot += puntos;
    partida.mensaje = `El rival ganó la mano. Suma ${puntos} ${puntos === 1 ? "punto" : "puntos"}.`;
  }

  comprobarFinPartida(partida);
}

function ganadorBaza(cartaJugador, cartaBot, manoDeLaRonda) {
  const fJ = fuerza(cartaJugador);
  const fB = fuerza(cartaBot);

  if (fJ > fB) return "jugador";
  if (fB > fJ) return "rival";
  return manoDeLaRonda === "jugador" ? "jugador" : "rival";
}

function comprobarBazas(partida) {
  let ganadasJugador = 0;
  let ganadasBot = 0;

  for (const b of partida.bazas) {
    if (b.ganador === "jugador") ganadasJugador++;
    if (b.ganador === "rival") ganadasBot++;
  }

  if (ganadasJugador >= 2) {
    finalizarMano(partida, "jugador");
    return;
  }
  if (ganadasBot >= 2) {
    finalizarMano(partida, "rival");
    return;
  }
  if (partida.bazas.length === 3) {
    finalizarMano(partida, ganadasJugador > ganadasBot ? "jugador" : "rival");
  }
}

function resolverBazaSiCompleta(partida) {
  if (partida.cartasJugadas.length < 2) return;

  const jugadaJugador = partida.cartasJugadas.find(j => j.jugador === "jugador");
  const jugadaBot = partida.cartasJugadas.find(j => j.jugador === "rival");
  if (!jugadaJugador || !jugadaBot) return;

  const ganador = ganadorBaza(jugadaJugador.carta, jugadaBot.carta, partida.manoInicial);
  partida.bazas.push({
    ganador,
    cartas: [jugadaJugador, jugadaBot]
  });
  partida.cartasJugadas = [];

  comprobarBazas(partida);

  if (!partida.manoTerminada) {
    partida.turno = ganador;
    partida.mensaje = ganador === "jugador"
      ? "Ganaste la baza. ¡Tu turno!"
      : "El rival ganó la baza. Turno del rival...";
  }
}

function nuevaMano(partida, alternarMano = false) {
  if (partida.partidaTerminada) return;

  if (alternarMano) {
    partida.manoInicial = partida.manoInicial === "jugador" ? "rival" : "jugador";
  }

  const mazo = mezclar(crearMazo());
  partida.cartasJugador = mazo.splice(0, 3);
  partida.cartasBot = mazo.splice(0, 3);
  partida.cartasJugadas = [];
  partida.bazas = [];

  partida.manoTerminada = false;
  partida.cantoPendiente = null;
  partida.quienCanto = null;

  partida.trucoNivel = 1;
  partida.puntosTruco = 1;
  partida.quienSubioTruco = null;

  partida.envidoCantado = false;
  partida.florPendiente = false;

  partida.turno = partida.manoInicial;

  const florJ = tieneFlor(partida.cartasJugador);
  const florB = tieneFlor(partida.cartasBot);

  if (partida.florHabilitada && florJ && !florB) {
    partida.florPendiente = true;
    partida.mensaje = "¡Tenés Flor! Podés cantarla.";
  } else if (partida.florHabilitada && florB && !florJ) {
    partida.puntosBot += 3;
    partida.mensaje = "El rival cantó Flor y sumó 3 puntos.";
    comprobarFinPartida(partida);
  } else if (partida.florHabilitada && florJ && florB) {
    const ptsJ = calcularFlor(partida.cartasJugador);
    const ptsB = calcularFlor(partida.cartasBot);
    if (ptsJ >= ptsB) {
      partida.puntosJugador += 3;
      partida.mensaje = `Flor contra Flor (${ptsJ} a ${ptsB}): ganás 3 puntos.`;
    } else {
      partida.puntosBot += 3;
      partida.mensaje = `Flor contra Flor (${ptsB} a ${ptsJ}): rival suma 3 puntos.`;
    }
    comprobarFinPartida(partida);
  } else {
    partida.mensaje = partida.turno === "jugador"
      ? "¡Sos mano! Elegí una carta o cantá."
      : "El rival es mano...";
  }

  if (!partida.manoTerminada && partida.turno === "rival") {
    pasoBot(partida);
  }
}

function elegirCartaBot(partida) {
  if (partida.cartasBot.length === 0) return null;

  // Ordenar cartas del bot de menor a mayor fuerza
  const ordenadas = [...partida.cartasBot].sort((a, b) => fuerza(a) - fuerza(b));
  const jugadaJugador = partida.cartasJugadas.find(j => j.jugador === "jugador");

  if (!jugadaJugador) {
    // Si el bot sale primero, juega una carta media/baja
    return ordenadas[Math.min(1, ordenadas.length - 1)];
  }

  // Si el jugador ya tiró, busca la carta más débil que le gane; si no le gana, tira la más baja
  const ganadora = ordenadas.find(c => fuerza(c) > fuerza(jugadaJugador.carta));
  return ganadora || ordenadas[0];
}

function resolverCantoBot(partida) {
  if (!partida.cantoPendiente) return;

  const tipo = partida.cantoPendiente;

  if (tipo === "envido") {
    const ptsBot = calcularEnvido(partida.cartasBot);
    const ptsJug = calcularEnvido(partida.cartasJugador);
    const acepta = ptsBot >= 23 || Math.random() < 0.55;

    partida.cantoPendiente = null;
    partida.quienCanto = null;
    partida.envidoCantado = true;

    if (!acepta) {
      partida.puntosJugador += 1;
      partida.mensaje = "El rival no quiso el Envido. Sumás 1 punto.";
      comprobarFinPartida(partida);
      return;
    }

    if (ptsJug >= ptsBot) {
      partida.puntosJugador += 2;
      partida.mensaje = `Ganaste el Envido (${ptsJug} vs ${ptsBot}). Sumás 2 puntos.`;
    } else {
      partida.puntosBot += 2;
      partida.mensaje = `El rival ganó el Envido (${ptsBot} vs ${ptsJug}). Suma 2 puntos.`;
    }
    comprobarFinPartida(partida);
    return;
  }

  if (tipo === "truco") {
    const maxFuerzaBot = Math.max(0, ...partida.cartasBot.map(fuerza));
    const acepta = maxFuerzaBot >= 8 || Math.random() < 0.6;

    partida.cantoPendiente = null;
    partida.quienCanto = null;

    if (!acepta) {
      const puntosNoQuerido = partida.trucoNivel - 1; // 1 si cantaste Truco (nivel pasó a 2)
      finalizarMano(partida, "jugador", puntosNoQuerido);
      return;
    }

    partida.puntosTruco = partida.trucoNivel;
    partida.quienSubioTruco = "rival";
    partida.mensaje = `El rival aceptó (${partida.puntosTruco} pts). ¡Tu turno!`;
  }
}

function pasoBot(partida) {
  if (partida.manoTerminada || partida.partidaTerminada) return;

  if (partida.cantoPendiente && partida.quienCanto === "jugador") {
    resolverCantoBot(partida);
    if (partida.manoTerminada || partida.partidaTerminada) return;
  }

  // Ocasionalmente el bot canta Truco cuando le toca y aún no subió
  if (
    !partida.cantoPendiente &&
    partida.turno === "rival" &&
    partida.trucoNivel < 4 &&
    partida.quienSubioTruco !== "rival" &&
    Math.random() < 0.22
  ) {
    partida.trucoNivel++;
    partida.cantoPendiente = "truco";
    partida.quienCanto = "rival";
    const nombresCanto = ["", "", "TRUCO", "RETRUCO", "VALE CUATRO"];
    partida.mensaje = `¡El rival te cantó ${nombresCanto[partida.trucoNivel]}!`;
    return;
  }

  if (partida.turno === "rival" && !partida.cantoPendiente) {
    const carta = elegirCartaBot(partida);
    if (!carta) return;

    partida.cartasBot = partida.cartasBot.filter(c => c.id !== carta.id);
    partida.cartasJugadas.push({ jugador: "rival", carta });
    resolverBazaSiCompleta(partida);
  }
}

function vista(partida) {
  return {
    id: partida.id,
    objetivo: partida.objetivo,
    florHabilitada: partida.florHabilitada,
    florPendiente: partida.florPendiente,
    tieneFlor: tieneFlor(partida.cartasJugador),
    cartas: partida.cartasJugador,
    cartasJugadas: partida.cartasJugadas,
    bazas: partida.bazas,
    cartasBotRestantes: partida.cartasBot.length,
    puntosJugador: partida.puntosJugador,
    puntosBot: partida.puntosBot,
    turno: partida.turno,
    manoInicial: partida.manoInicial,
    trucoNivel: partida.trucoNivel,
    puntosTruco: partida.puntosTruco,
    cantoPendiente: partida.quienCanto === "rival" ? partida.cantoPendiente : null,
    envidoCantado: partida.envidoCantado,
    mensaje: partida.mensaje,
    manoTerminada: partida.manoTerminada,
    partidaTerminada: partida.partidaTerminada
  };
}

app.get("/api/salud", (req, res) => {
  res.json({ funcionando: true });
});

app.post("/api/partida/nueva", (req, res) => {
  const objetivo = Number(req.body?.objetivo) === 30 ? 30 : 15;

  const partida = {
    id: crypto.randomUUID(),
    objetivo,
    florHabilitada: objetivo === 30,
    manoInicial: "jugador",
    puntosJugador: 0,
    puntosBot: 0,
    cartasJugador: [],
    cartasBot: [],
    cartasJugadas: [],
    bazas: [],
    turno: "jugador",
    trucoNivel: 1,
    puntosTruco: 1,
    quienSubioTruco: null,
    cantoPendiente: null,
    quienCanto: null,
    florPendiente: false,
    envidoCantado: false,
    manoTerminada: false,
    partidaTerminada: false,
    mensaje: "Partida iniciada."
  };

  nuevaMano(partida, false);
  partidas.set(partida.id, partida);

  res.json(vista(partida));
});

app.post("/api/partida/:id/siguiente-mano", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (partida.partidaTerminada) return res.status(400).json({ error: "La partida ya terminó." });

  nuevaMano(partida, true);
  res.json(vista(partida));
});

app.get("/api/partida/:id", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  res.json(vista(partida));
});

app.post("/api/partida/:id/jugar", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (partida.manoTerminada || partida.partidaTerminada) {
    return res.status(400).json({ error: "La mano ya terminó." });
  }
  if (partida.cantoPendiente) {
    return res.status(400).json({ error: "Primero tenés que responder al canto." });
  }
  if (partida.turno !== "jugador") {
    return res.status(400).json({ error: "No es tu turno." });
  }

  const indice = partida.cartasJugador.findIndex(c => c.id === req.body?.cartaId);
  if (indice === -1) return res.status(400).json({ error: "Carta inválida." });

  const [carta] = partida.cartasJugador.splice(indice, 1);
  partida.cartasJugadas.push({ jugador: "jugador", carta });

  resolverBazaSiCompleta(partida);

  if (!partida.manoTerminada && !partida.partidaTerminada && partida.turno === "rival") {
    pasoBot(partida);
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/truco", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (partida.manoTerminada || partida.partidaTerminada || partida.cantoPendiente) {
    return res.status(400).json({ error: "No se puede cantar Truco ahora." });
  }
  if (partida.trucoNivel >= 4) {
    return res.status(400).json({ error: "Ya se llegó a Vale cuatro." });
  }
  if (partida.quienSubioTruco === "jugador") {
    return res.status(400).json({ error: "El rival tiene el turno para subir el Truco." });
  }

  partida.trucoNivel++;
  partida.cantoPendiente = "truco";
  partida.quienCanto = "jugador";

  resolverCantoBot(partida);
  if (!partida.manoTerminada && !partida.partidaTerminada && partida.turno === "rival" && !partida.cantoPendiente) {
    pasoBot(partida);
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/envido", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (partida.manoTerminada || partida.partidaTerminada || partida.cantoPendiente) {
    return res.status(400).json({ error: "No se puede cantar Envido ahora." });
  }
  if (partida.bazas.length > 0 || partida.envidoCantado) {
    return res.status(400).json({ error: "El Envido solo se canta en la primera ronda." });
  }
  if (partida.florPendiente || tieneFlor(partida.cartasJugador) || tieneFlor(partida.cartasBot)) {
    return res.status(400).json({ error: "Hay Flor en juego; no corresponde Envido." });
  }

  partida.cantoPendiente = "envido";
  partida.quienCanto = "jugador";

  resolverCantoBot(partida);
  if (!partida.manoTerminada && !partida.partidaTerminada && partida.turno === "rival" && !partida.cantoPendiente) {
    pasoBot(partida);
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/flor", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (!partida.florHabilitada) {
    return res.status(400).json({ error: "Flor solo está habilitada en partidas a 30 puntos." });
  }
  if (!tieneFlor(partida.cartasJugador) || !partida.florPendiente) {
    return res.status(400).json({ error: "No tenés Flor pendiente." });
  }

  const florJ = calcularFlor(partida.cartasJugador);
  const florB = calcularFlor(partida.cartasBot);

  if (florJ >= florB) {
    partida.puntosJugador += 3;
    partida.mensaje = `¡Cantaste Flor (${florJ}) y sumás 3 puntos!`;
  } else {
    partida.puntosBot += 3;
    partida.mensaje = `Cantaste Flor (${florJ}), pero el rival tenía ${florB} y suma 3 puntos.`;
  }

  partida.florPendiente = false;
  comprobarFinPartida(partida);

  res.json(vista(partida));
});

app.post("/api/partida/:id/responder", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (!partida.cantoPendiente || partida.quienCanto !== "rival") {
    return res.status(400).json({ error: "No hay ningún canto del rival pendiente de respuesta." });
  }

  const acepta = Boolean(req.body?.acepta);
  const tipo = partida.cantoPendiente;

  partida.cantoPendiente = null;
  partida.quienCanto = null;

  if (tipo === "envido") {
    partida.envidoCantado = true;
    if (!acepta) {
      partida.puntosBot += 1;
      partida.mensaje = "No quisiste el Envido. El rival suma 1 punto.";
      comprobarFinPartida(partida);
    } else {
      const ptsJ = calcularEnvido(partida.cartasJugador);
      const ptsB = calcularEnvido(partida.cartasBot);
      if (ptsJ >= ptsB) {
        partida.puntosJugador += 2;
        partida.mensaje = `Ganaste el Envido (${ptsJ} vs ${ptsB}). Sumás 2 puntos.`;
      } else {
        partida.puntosBot += 2;
        partida.mensaje = `El rival ganó el Envido (${ptsB} vs ${ptsJ}). Suma 2 puntos.`;
      }
      comprobarFinPartida(partida);
    }
  } else if (tipo === "truco") {
    if (!acepta) {
      const puntosNoQuerido = partida.trucoNivel - 1;
      finalizarMano(partida, "rival", puntosNoQuerido);
    } else {
      partida.puntosTruco = partida.trucoNivel;
      partida.quienSubioTruco = "jugador";
      partida.mensaje = `Aceptaste (${partida.puntosTruco} pts). ¡Tu turno!`;
    }
  }

  if (!partida.manoTerminada && !partida.partidaTerminada && partida.turno === "rival" && !partida.cantoPendiente) {
    pasoBot(partida);
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/mazo", (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: "Partida no encontrada." });
  if (partida.manoTerminada || partida.partidaTerminada) {
    return res.status(400).json({ error: "La mano ya terminó." });
  }

  const puntosAlMazo = partida.envidoCantado ? partida.puntosTruco : Math.max(1, partida.puntosTruco);
  finalizarMano(partida, "rival", puntosAlMazo);
  res.json(vista(partida));
});

io.on("connection", socket => {
  console.log("Jugador conectado:", socket.id);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`TRUCOIN funcionando en el puerto ${PORT}`);
});
    
