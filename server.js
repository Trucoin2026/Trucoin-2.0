
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static("public"));

const partidas = new Map();

const palos = ["espadas", "bastos", "oros", "copas"];
const valores = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];

function crearMazo() {
  return palos.flatMap(palo =>
    valores.map(valor => ({ valor, palo }))
  );
}

function mezclar(mazo) {
  for (let i = mazo.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mazo[i], mazo[j]] = [mazo[j], mazo[i]];
  }
  return mazo;
}

function fuerza(c) {
  if (c.valor === 1 && c.palo === "espadas") return 14;
  if (c.valor === 1 && c.palo === "bastos") return 13;
  if (c.valor === 7 && c.palo === "espadas") return 12;
  if (c.valor === 7 && c.palo === "oros") return 11;
  if (c.valor === 3) return 10;
  if (c.valor === 2) return 9;
  if (c.valor === 1) return 8;
  if (c.valor === 12) return 7;
  if (c.valor === 11) return 6;
  if (c.valor === 10) return 5;
  if (c.valor === 7) return 4;
  if (c.valor === 6) return 3;
  if (c.valor === 5) return 2;
  return 1;
}

function valorEnvido(carta) {
  return carta.valor >= 10 ? 0 : carta.valor;
}

function calcularEnvido(cartas) {
  let mejor = 0;

  for (let i = 0; i < cartas.length; i++) {
    for (let j = i + 1; j < cartas.length; j++) {
      if (cartas[i].palo === cartas[j].palo) {
        mejor = Math.max(
          mejor,
          20 + valorEnvido(cartas[i]) + valorEnvido(cartas[j])
        );
      }
    }
  }

  for (const carta of cartas) {
    mejor = Math.max(mejor, valorEnvido(carta));
  }

  return mejor;
}

function calcularFlor(cartas) {
  if (!cartas || cartas.length !== 3) return null;

  const mismoPalo = cartas.every(
    carta => carta.palo === cartas[0].palo
  );

  if (!mismoPalo) return null;

  return 20 + cartas.reduce(
    (total, carta) => total + valorEnvido(carta),
    0
  );
}

function vista(p) {
  return {
    id: p.id,
    cartas: p.jugador,
    cartasJugadas: p.cartasJugadas,
    puntosJugador: p.puntosJugador,
    puntosBot: p.puntosBot,
    bazasJugador: p.bazasJugador,
    bazasBot: p.bazasBot,
    objetivo: p.objetivo,
    florHabilitada: p.florHabilitada,
    florPendiente: p.florPendiente,
    tieneFlor: calcularFlor(p.jugador) !== null,
    turno: p.turno,
    estado: p.estado,
    apuesta: p.apuesta,
    mensaje: p.mensaje
  };
}

function comprobarFinal(p) {
  if (p.puntosJugador >= p.objetivo) {
    p.estado = "terminada";
    p.mensaje = "¡Ganaste la partida!";
  }

  if (p.puntosBot >= p.objetivo) {
    p.estado = "terminada";
    p.mensaje = "El rival ganó la partida.";
  }
}

function repartirNuevaMano(p) {
  const mazo = mezclar(crearMazo());

  p.jugador = mazo.splice(0, 3);
  p.bot = mazo.splice(0, 3);
  p.cartasJugadas = [];
  p.bazasJugador = 0;
  p.bazasBot = 0;
  p.turno = "jugador";
  p.apuesta = null;
  p.nivelTruco = 1;

  const florJugador = calcularFlor(p.jugador);
  const florBot = calcularFlor(p.bot);

  p.florPendiente = florJugador !== null;

  if (florBot !== null && florJugador === null) {
    p.puntosBot += 3;
    p.mensaje = "El rival cantó Flor y sumó 3 puntos.";
    comprobarFinal(p);
  } else if (florJugador !== null) {
    p.mensaje = "¡Tenés Flor! Debés cantarla antes de jugar.";
  } else {
    p.mensaje = "Nueva mano. ¡Tu turno!";
  }
}

function crearPartida(objetivo) {
  const mazo = mezclar(crearMazo());

  const jugador = mazo.splice(0, 3);
  const bot = mazo.splice(0, 3);

  const p = {
    id: crypto.randomUUID(),
    jugador,
    bot,
    cartasJugadas: [],
    puntosJugador: 0,
    puntosBot: 0,
    bazasJugador: 0,
    bazasBot: 0,
    objetivo,
    florHabilitada: objetivo === 30,
    florPendiente: false,
    turno: "jugador",
    estado: "jugando",
    apuesta: null,
    nivelTruco: 1,
    mensaje: "¡Comienza la partida!"
  };

  partidas.set(p.id, p);

  const florJugador = calcularFlor(jugador);
  const florBot = calcularFlor(bot);

  p.florPendiente = p.florHabilitada && florJugador !== null;

  if (p.florHabilitada && florBot !== null && florJugador === null) {
    p.puntosBot = 3;
    p.mensaje = "El rival cantó Flor y sumó 3 puntos.";
    comprobarFinal(p);
  } else if (p.florPendiente) {
    p.mensaje = "¡Tenés Flor! Debés cantarla antes de jugar.";
  }

  return p;
}

function resolverMano(p) {
  const puntos = p.nivelTruco;

  if (p.bazasJugador > p.bazasBot) {
    p.puntosJugador += puntos;
    p.mensaje = "Ganaste la mano: +" + puntos + " puntos.";
  } else if (p.bazasBot > p.bazasJugador) {
    p.puntosBot += puntos;
    p.mensaje = "El rival ganó la mano: +" + puntos + " puntos.";
  } else {
    p.puntosJugador += puntos;
    p.mensaje = "Mano empatada. Punto para vos.";
  }

  comprobarFinal(p);

  if (p.estado !== "terminada") {
    repartirNuevaMano(p);
  }
}

function jugarCarta(p, indice) {
  if (p.estado !== "jugando") {
    return { error: "La partida terminó." };
  }

  if (p.florPendiente) {
    return { error: "Primero tenés que cantar Flor." };
  }

  if (p.apuesta) {
    return { error: "Primero tenés que responder la apuesta." };
  }

  if (!Number.isInteger(indice) ||
      indice < 0 ||
      indice >= p.jugador.length) {
    return { error: "Carta inválida." };
  }

  const cartaJugador = p.jugador.splice(indice, 1)[0];

  const indiceBot = Math.floor(Math.random() * p.bot.length);
  const cartaBot = p.bot.splice(indiceBot, 1)[0];

  const fJugador = fuerza(cartaJugador);
  const fBot = fuerza(cartaBot);

  let resultado = "empate";

  if (fJugador > fBot) {
    p.bazasJugador++;
    resultado = "jugador";
  } else if (fBot > fJugador) {
    p.bazasBot++;
    resultado = "bot";
  }

  p.cartasJugadas.push({
    jugador: cartaJugador,
    bot: cartaBot,
    resultado
  });

  p.mensaje =
    resultado === "jugador" ? "Ganaste esta baza." :
    resultado === "bot" ? "El rival ganó esta baza." :
    "La baza terminó empatada.";

  if (
    p.bazasJugador >= 2 ||
    p.bazasBot >= 2 ||
    p.jugador.length === 0
  ) {
    resolverMano(p);
  }

  return { resultado, partida: vista(p) };
}

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

app.post("/api/partida/nueva", (req, res) => {
  const objetivo = Number(req.body.objetivo || 15);

  if (![15, 30].includes(objetivo)) {
    return res.status(400).json({
      error: "Elegí una partida a 15 o 30 puntos."
    });
  }

  const p = crearPartida(objetivo);
  res.json(vista(p));
});

app.get("/api/partida/:id", (req, res) => {
  const p = partidas.get(req.params.id);

  if (!p) {
    return res.status(404).json({
      error: "Partida no encontrada."
    });
  }

  res.json(vista(p));
});

app.post("/api/partida/:id/jugar", (req, res) => {
  const p = partidas.get(req.params.id);

  if (!p) {
    return res.status(404).json({
      error: "Partida no encontrada."
    });
  }

  const resultado = jugarCarta(p, Number(req.body.indice));

  if (resultado.error) {
    return res.status(400).json(resultado);
  }

  res.json(resultado);
});

app.post("/api/partida/:id/envido", (req, res) => {
  const p = partidas.get(req.params.id);

  if (!p || p.estado !== "jugando") {
    return res.status(400).json({
      error: "Partida no disponible."
    });
  }

  if (p.florPendiente ||
      calcularFlor(p.jugador) !== null ||
      calcularFlor(p.bot) !== null) {
    return res.status(400).json({
      error: "Hay Flor en juego. No se puede cantar Envido."
    });
  }

  if (p.cartasJugadas.length > 0 || p.apuesta) {
    return res.status(400).json({
      error: "No se puede cantar Envido ahora."
    });
  }

  const tipo = req.body.tipo;

  const valoresPuntos = {
    envido: 2,
    real: 3,
    falta: Math.max(
      1,
      p.objetivo - Math.min(p.puntosJugador, p.puntosBot)
    )
  };

  if (!valoresPuntos[tipo]) {
    return res.status(400).json({
      error: "Canto inválido."
    });
  }

  const jugador = calcularEnvido(p.jugador);
  const bot = calcularEnvido(p.bot);

  const botQuiere = Math.random() < 0.75;

  if (!botQuiere) {
    p.puntosJugador += 1;
    p.mensaje = "El rival no quiso. Ganaste 1 punto.";
  } else {
    const puntos = valoresPuntos[tipo];

    if (jugador >= bot) {
      p.puntosJugador += puntos;
      p.mensaje =
        "Ganaste el Envido: " + jugador + " a " + bot + ".";
    } else {
      p.puntosBot += puntos;
      p.mensaje =
        "El rival ganó el Envido: " + bot + " a " + jugador + ".";
    }
  }

  comprobarFinal(p);
  res.json(vista(p));
});

app.post("/api/partida/:id/flor", (req, res) => {
  const p = partidas.get(req.params.id);

  if (!p || p.estado !== "jugando") {
    return res.status(400).json({
      error: "Partida no disponible."
    });
  }

  if (!p.florHabilitada || p.objetivo !== 30) {
    return res.status(400).json({
      error: "La Flor solamente está habilitada a 30 puntos."
    });
  }

  if (!p.florPendiente) {
    return res.status(400).json({
      error: "No tenés Flor para cantar."
    });
  }

  const jugador = calcularFlor(p.jugador);
  const bot = calcularFlor(p.bot);

  if (jugador === null) {
    return res.status(400).json({
      error: "Tus cartas no tienen Flor."
    });
  }

  p.florPendiente = false;

  if (bot === null) {
    p.puntosJugador += 3;
    p.mensaje = "¡Flor! El rival no tiene Flor. Ganaste 3 puntos.";
  } else if (jugador >= bot) {
    p.puntosJugador += 3;
    p.mensaje =
      "¡Ganaste la Flor! " + jugador + " a " + bot + ".";
  } else {
    p.puntosBot += 3;
    p.mensaje =
      "El rival ganó la Flor: " + bot + " a " + jugador + ".";
  }

  comprobarFinal(p);
  res.json(vista(p));
});

app.post("/api/partida/:id/truco", (req, res) => {
  const p = partidas.get(req.params.id);

  if (!p || p.estado !== "jugando" || p.apuesta) {
    return res.status(400).json({
      error: "No se puede cantar Truco ahora."
    });
  }

  if (p.florPendiente) {
    return res.status(400).json({
      error: "Primero tenés que resolver la Flor."
    });
  }

  const niveles = {
    truco: 2,
    retruco: 3,
    vale4: 4
  };

  const tipo = req.body.tipo;

  if (!niveles[tipo] || niveles[tipo] <= p.nivelTruco) {
    return res.status(400).json({
      error: "Canto inválido."
    });
  }

  p.nivelTruco = niveles[tipo];
  p.mensaje = "El rival aceptó el " + tipo + ".";
  res.json(vista(p));
});

io.on("connection", socket => {
  console.log("Jugador conectado:", socket.id);

  socket.on("disconnect", () => {
    console.log("Jugador desconectado:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("TRUCOIN funcionando en puerto", PORT);
});
      
