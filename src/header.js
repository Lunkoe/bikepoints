// ==UserScript==
// @name         Bikepoints
// @namespace    https://github.com/Lunkoe/bikepoints
// @version      0.3.1
// @description  Visualiseur automnal des points remarquables, lieux inédits, cimetières (JSON paresseux) et magasins Lidl / E.Leclerc sur Komoot.
// @author       Lunkoe
// @match        https://www.komoot.com/*
// @match        https://www.komoot.fr/*
// @match        https://www.komoot.de/*
// @match        https://www.komoot.nl/*
// @noframes
// @grant        unsafeWindow
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      query.wikidata.org
// @connect      overpass.private.coffee
// @connect      maps.mail.ru
// @connect      overpass-api.de
// @connect      raw.githubusercontent.com
// @connect      github.com
// @connect      media.githubusercontent.com
// @connect      www.geoboundaries.org
// @connect      www.odwb.be
// @require      https://raw.githubusercontent.com/Lunkoe/bikepoints/main/stores-data.js
// @updateURL    https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js
// @downloadURL  https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js
// @run-at       document-idle
// ==/UserScript==