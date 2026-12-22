# Off Colour

An online party game for 2 to 12 people. One player describes a colour without naming it; everyone else hunts for it on a colour wheel.

It's in the same family as Hues and Cues, but it's an independent game with its own board, scoring and artwork, and has no connection to that game or its publisher.

## How a turn works

1. The clue giver picks one of three colours and gives a clue of up to three words. Colour names, "light" and "dark" are blocked.
2. Everyone else drops a pin on the wheel. Pins stay hidden from other guessers.
3. The clue giver sees where the pins landed and gives a second clue.
4. Each guesser can move their pin once more, then the colour is revealed.

Guessers score up to 100 depending on how close their colour looks to the target, measured in OKLab, and the closest gets 10 extra. The clue giver scores the average of everyone's guesses, so good clues pay. Everyone gives clues the same number of times.

## Run it locally

There's no build step and nothing to install.

    npm start          # serves on http://localhost:8080
    npm test           # rules tests, needs Node 20+

Opening `index.html` straight from disk won't work, because browsers block JavaScript modules on `file://`. To try it alone, host in one tab and join from another.

## Put it online

In the repository, go to Settings, then Pages, choose "Deploy from a branch", and select `main` and `/ (root)`.

## How it connects

Browsers talk directly to each other over WebRTC using [PeerJS](https://peerjs.com). The free public PeerJS broker introduces them. To use your own broker, edit `js/config.js`.

- The host's tab runs the game. If it closes, the game is over. Guests can refresh and rejoin with their score intact.
- Strict corporate networks and some VPNs block WebRTC, so players behind them may not be able to join.
- The host's browser holds the answer, so a host who opens dev tools can cheat.

## Files

    js/game.js      rules and scoring, no DOM or network
    js/colour.js    the wheel and colour distance
    js/net.js       hosting, joining, reconnecting
    js/app.js       interface
    vendor/         PeerJS (MIT) and Bricolage Grotesque (OFL)
