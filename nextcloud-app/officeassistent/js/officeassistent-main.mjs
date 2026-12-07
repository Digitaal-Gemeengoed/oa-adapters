import { n as e, t } from "./officeassistent-rolldown-runtime-DuJkD5qS.mjs";
import { a as n, i as r, n as i, r as a, t as o } from "./officeassistent-logger-Bkd5HdTN.mjs";
// node_modules/@nextcloud/router/dist/index.mjs
function s(e, t, n) {
	let r = {
		ocsVersion: 2,
		...n || {}
	};
	f(r);
	let i = r.ocsVersion === 1 ? 1 : 2;
	return (n?.baseURL ?? l()) + "/ocs/v" + i + ".php" + c(e, t, n);
}
function c(e, t, n) {
	let r = {
		escape: !0,
		...n || {}
	};
	return e.charAt(0) !== "/" && (e = "/" + e), function(e, t) {
		return t ||= {}, e.replace(/{([^{}]*)}/g, function(e, n) {
			let i = t[n];
			return r.escape ? encodeURIComponent(typeof i == "string" || typeof i == "number" ? i.toString() : e) : typeof i == "string" || typeof i == "number" ? i.toString() : e;
		});
	}(e, t || {});
}
function l() {
	return d(), window.location.protocol + "//" + window.location.host + u();
}
function u() {
	d();
	let e = window._oc_webroot;
	if (e === void 0) {
		e = location.pathname;
		let t = e.indexOf("/index.php/");
		if (t !== -1) e = e.slice(0, t);
		else {
			let t = e.indexOf("/", 1);
			e = e.slice(0, t > 0 ? t : void 0);
		}
	}
	return e;
}
function d() {
	if (typeof window > "u") throw Error("This function is only available in a DOM environment");
}
function f(e) {
	if (typeof window > "u" && !e?.baseURL) throw Error("This function requires baseURL option to be provided in non-DOM environments");
}
// node_modules/typescript-event-target/dist/index.mjs
var p = class extends EventTarget {
	dispatchTypedEvent(e, t) {
		return super.dispatchEvent(t);
	}
}, m = class extends p {};
function ee() {
	return i.registry ??= new m(), i.registry;
}
// node_modules/@nextcloud/files/dist/ui/actions/fileAction.mjs
var h = Object.freeze({
	DEFAULT: "default",
	HIDDEN: "hidden"
});
function g(e) {
	te(e), i.fileActions ??= /* @__PURE__ */ new Map(), i.fileActions.has(e.id) ? o.error(`FileAction ${e.id} already registered`, { action: e }) : (i.fileActions.set(e.id, e), ee().dispatchTypedEvent("register:action", new CustomEvent("register:action", { detail: e })));
}
function te(e) {
	if (!e.id || typeof e.id != "string") throw Error("Invalid id");
	if (!e.displayName || typeof e.displayName != "function") throw Error("Invalid displayName function");
	if ("title" in e && typeof e.title != "function") throw Error("Invalid title function");
	if (!e.iconSvgInline || typeof e.iconSvgInline != "function") throw Error("Invalid iconSvgInline function");
	if (!e.exec || typeof e.exec != "function") throw Error("Invalid exec function");
	if ("enabled" in e && typeof e.enabled != "function") throw Error("Invalid enabled function");
	if ("execBatch" in e && typeof e.execBatch != "function") throw Error("Invalid execBatch function");
	if ("order" in e && typeof e.order != "number") throw Error("Invalid order");
	if (e.destructive !== void 0 && typeof e.destructive != "boolean") throw Error("Invalid destructive flag");
	if ("parent" in e && typeof e.parent != "string") throw Error("Invalid parent");
	if (e.default && !Object.values(h).includes(e.default)) throw Error("Invalid default");
	if ("inline" in e && typeof e.inline != "function") throw Error("Invalid inline function");
	if ("renderInline" in e && typeof e.renderInline != "function") throw Error("Invalid renderInline function");
	if ("hotkey" in e && e.hotkey !== void 0) {
		if (typeof e.hotkey != "object") throw Error("Invalid hotkey configuration");
		if (typeof e.hotkey.key != "string" || !e.hotkey.key) throw Error("Missing or invalid hotkey key");
		if (typeof e.hotkey.description != "string" || !e.hotkey.description) throw Error("Missing or invalid hotkey description");
	}
}
// node_modules/@nextcloud/files/dist/node/fileType.mjs
var _ = Object.freeze({
	Folder: "folder",
	File: "file"
});
// node_modules/@nextcloud/initial-state/dist/index.js
function v(e, t, n) {
	let r = `#initial-state-${e}-${t}`;
	if (window._nc_initial_state?.has(r)) return window._nc_initial_state.get(r);
	window._nc_initial_state || (window._nc_initial_state = /* @__PURE__ */ new Map());
	let i = document.querySelector(r);
	if (i === null) {
		if (n !== void 0) return n;
		throw Error(`Could not find initial state ${t} of ${e}`);
	}
	try {
		let e = JSON.parse(atob(i.value));
		return window._nc_initial_state.set(r, e), e;
	} catch (r) {
		if (console.error("[@nextcloud/initial-state] Could not parse initial state", {
			key: t,
			app: e,
			error: r
		}), n !== void 0) return n;
		throw Error(`Could not parse initial state ${t} of ${e}`, { cause: r });
	}
}
// __vite-browser-external
var ne = /* @__PURE__ */ t(((e, t) => {
	t.exports = {};
})), y = /* @__PURE__ */ e((/* @__PURE__ */ t(((e, t, n) => {
	(function(e) {
		e.parser = function(e, t) {
			return new n(e, t);
		}, e.SAXParser = n, e.SAXStream = u, e.createStream = c, e.MAX_BUFFER_LENGTH = 65536;
		var t = [
			"comment",
			"sgmlDecl",
			"textNode",
			"tagName",
			"doctype",
			"procInstName",
			"procInstBody",
			"entity",
			"attribName",
			"attribValue",
			"cdata",
			"script"
		];
		e.EVENTS = [
			"text",
			"processinginstruction",
			"sgmldeclaration",
			"doctype",
			"comment",
			"opentagstart",
			"attribute",
			"opentag",
			"closetag",
			"opencdata",
			"cdata",
			"closecdata",
			"error",
			"end",
			"ready",
			"script",
			"opennamespace",
			"closenamespace"
		];
		function n(t, r) {
			if (!(this instanceof n)) return new n(t, r);
			var a = this;
			i(a), a.q = a.c = "", a.bufferCheckPosition = e.MAX_BUFFER_LENGTH, a.encoding = null, a.opt = r || {}, a.opt.lowercase = a.opt.lowercase || a.opt.lowercasetags, a.looseCase = a.opt.lowercase ? "toLowerCase" : "toUpperCase", a.opt.maxEntityCount = a.opt.maxEntityCount || 512, a.opt.maxEntityDepth = a.opt.maxEntityDepth || 4, a.entityCount = a.entityDepth = 0, a.tags = [], a.closed = a.closedRoot = a.sawRoot = !1, a.tag = a.error = null, a.strict = !!t, a.noscript = !!(t || a.opt.noscript), a.state = x.BEGIN, a.strictEntities = a.opt.strictEntities, a.ENTITIES = a.strictEntities ? Object.create(e.XML_ENTITIES) : Object.create(e.ENTITIES), a.attribList = [], a.opt.xmlns && (a.ns = Object.create(ee)), a.opt.unquotedAttributeValues === void 0 && (a.opt.unquotedAttributeValues = !t), a.trackPosition = a.opt.position !== !1, a.trackPosition && (a.position = a.line = a.column = 0), C(a, "onready");
		}
		Object.create || (Object.create = function(e) {
			function t() {}
			return t.prototype = e, new t();
		}), Object.keys || (Object.keys = function(e) {
			var t = [];
			for (var n in e) e.hasOwnProperty(n) && t.push(n);
			return t;
		});
		function r(n) {
			for (var r = Math.max(e.MAX_BUFFER_LENGTH, 10), i = 0, a = 0, o = t.length; a < o; a++) {
				var s = n[t[a]].length;
				if (s > r) switch (t[a]) {
					case "textNode":
						D(n);
						break;
					case "cdata":
						E(n, "oncdata", n.cdata), n.cdata = "";
						break;
					case "script":
						E(n, "onscript", n.script), n.script = "";
						break;
					default: k(n, "Max buffer length exceeded: " + t[a]);
				}
				i = Math.max(i, s);
			}
			n.bufferCheckPosition = e.MAX_BUFFER_LENGTH - i + n.position;
		}
		function i(e) {
			for (var n = 0, r = t.length; n < r; n++) e[t[n]] = "";
		}
		function a(e) {
			D(e), e.cdata !== "" && (E(e, "oncdata", e.cdata), e.cdata = ""), e.script !== "" && (E(e, "onscript", e.script), e.script = "");
		}
		n.prototype = {
			end: function() {
				A(this);
			},
			write: V,
			resume: function() {
				return this.error = null, this;
			},
			close: function() {
				return this.write(null);
			},
			flush: function() {
				a(this);
			}
		};
		var o;
		try {
			o = ne().Stream;
		} catch {
			o = function() {};
		}
		o ||= function() {};
		var s = e.EVENTS.filter(function(e) {
			return e !== "error" && e !== "end";
		});
		function c(e, t) {
			return new u(e, t);
		}
		function l(e, t) {
			if (e.length >= 2) {
				if (e[0] === 255 && e[1] === 254) return "utf-16le";
				if (e[0] === 254 && e[1] === 255) return "utf-16be";
			}
			return e.length >= 3 && e[0] === 239 && e[1] === 187 && e[2] === 191 ? "utf8" : e.length >= 4 ? e[0] === 60 && e[1] === 0 && e[2] === 63 && e[3] === 0 ? "utf-16le" : e[0] === 0 && e[1] === 60 && e[2] === 0 && e[3] === 63 ? "utf-16be" : "utf8" : t ? "utf8" : null;
		}
		function u(e, t) {
			if (!(this instanceof u)) return new u(e, t);
			o.apply(this), this._parser = new n(e, t), this.writable = !0, this.readable = !0;
			var r = this;
			this._parser.onend = function() {
				r.emit("end");
			}, this._parser.onerror = function(e) {
				r.emit("error", e), r._parser.error = null;
			}, this._decoder = null, this._decoderBuffer = null, s.forEach(function(e) {
				Object.defineProperty(r, "on" + e, {
					get: function() {
						return r._parser["on" + e];
					},
					set: function(t) {
						if (!t) return r.removeAllListeners(e), r._parser["on" + e] = t, t;
						r.on(e, t);
					},
					enumerable: !0,
					configurable: !1
				});
			});
		}
		u.prototype = Object.create(o.prototype, { constructor: { value: u } }), u.prototype._decodeBuffer = function(e, t) {
			if (this._decoderBuffer &&= (e = Buffer.concat([this._decoderBuffer, e]), null), !this._decoder) {
				var n = l(e, t);
				if (!n) return this._decoderBuffer = e, "";
				this._parser.encoding = n, this._decoder = new TextDecoder(n);
			}
			return this._decoder.decode(e, { stream: !t });
		}, u.prototype.write = function(e) {
			if (typeof Buffer == "function" && typeof Buffer.isBuffer == "function" && Buffer.isBuffer(e)) e = this._decodeBuffer(e, !1);
			else if (this._decoderBuffer) {
				var t = this._decodeBuffer(Buffer.alloc(0), !0);
				t && (this._parser.write(t), this.emit("data", t));
			}
			return this._parser.write(e.toString()), this.emit("data", e), !0;
		}, u.prototype.end = function(e) {
			if (e && e.length && this.write(e), this._decoderBuffer) {
				var t = this._decodeBuffer(Buffer.alloc(0), !0);
				t && (this._parser.write(t), this.emit("data", t));
			} else if (this._decoder) {
				var n = this._decoder.decode();
				n && (this._parser.write(n), this.emit("data", n));
			}
			return this._parser.end(), !0;
		}, u.prototype.on = function(e, t) {
			var n = this;
			return !n._parser["on" + e] && s.indexOf(e) !== -1 && (n._parser["on" + e] = function() {
				var t = arguments.length === 1 ? [arguments[0]] : Array.apply(null, arguments);
				t.splice(0, 0, e), n.emit.apply(n, t);
			}), o.prototype.on.call(n, e, t);
		};
		var d = /^\[CDATA\[$/i, f = /^DOCTYPE$/i, p = "http://www.w3.org/XML/1998/namespace", m = "http://www.w3.org/2000/xmlns/", ee = {
			xml: p,
			xmlns: m
		}, h = /[:_A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]/, g = /[:_A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u00B7\u0300-\u036F\u203F-\u2040.\d-]/, te = /[#:_A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]/, _ = /[#:_A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u00B7\u0300-\u036F\u203F-\u2040.\d-]/;
		function v(e) {
			return e === " " || e === "\n" || e === "\r" || e === "	";
		}
		function y(e) {
			return e === "\"" || e === "'";
		}
		function re(e) {
			return e === ">" || v(e);
		}
		function b(e, t) {
			return e.test(t);
		}
		function ie(e, t) {
			return !b(e, t);
		}
		var x = 0;
		for (var S in e.STATE = {
			BEGIN: x++,
			BEGIN_WHITESPACE: x++,
			TEXT: x++,
			TEXT_ENTITY: x++,
			OPEN_WAKA: x++,
			SGML_DECL: x++,
			SGML_DECL_QUOTED: x++,
			DOCTYPE: x++,
			DOCTYPE_QUOTED: x++,
			DOCTYPE_DTD: x++,
			DOCTYPE_DTD_QUOTED: x++,
			COMMENT_STARTING: x++,
			COMMENT: x++,
			COMMENT_ENDING: x++,
			COMMENT_ENDED: x++,
			CDATA: x++,
			CDATA_ENDING: x++,
			CDATA_ENDING_2: x++,
			PROC_INST: x++,
			PROC_INST_BODY: x++,
			PROC_INST_ENDING: x++,
			OPEN_TAG: x++,
			OPEN_TAG_SLASH: x++,
			ATTRIB: x++,
			ATTRIB_NAME: x++,
			ATTRIB_NAME_SAW_WHITE: x++,
			ATTRIB_VALUE: x++,
			ATTRIB_VALUE_QUOTED: x++,
			ATTRIB_VALUE_CLOSED: x++,
			ATTRIB_VALUE_UNQUOTED: x++,
			ATTRIB_VALUE_ENTITY_Q: x++,
			ATTRIB_VALUE_ENTITY_U: x++,
			CLOSE_TAG: x++,
			CLOSE_TAG_SAW_WHITE: x++,
			SCRIPT: x++,
			SCRIPT_ENDING: x++
		}, e.XML_ENTITIES = Object.assign(Object.create(null), {
			amp: "&",
			gt: ">",
			lt: "<",
			quot: "\"",
			apos: "'"
		}), e.ENTITIES = Object.assign(Object.create(null), {
			amp: "&",
			gt: ">",
			lt: "<",
			quot: "\"",
			apos: "'",
			AElig: 198,
			Aacute: 193,
			Acirc: 194,
			Agrave: 192,
			Aring: 197,
			Atilde: 195,
			Auml: 196,
			Ccedil: 199,
			ETH: 208,
			Eacute: 201,
			Ecirc: 202,
			Egrave: 200,
			Euml: 203,
			Iacute: 205,
			Icirc: 206,
			Igrave: 204,
			Iuml: 207,
			Ntilde: 209,
			Oacute: 211,
			Ocirc: 212,
			Ograve: 210,
			Oslash: 216,
			Otilde: 213,
			Ouml: 214,
			THORN: 222,
			Uacute: 218,
			Ucirc: 219,
			Ugrave: 217,
			Uuml: 220,
			Yacute: 221,
			aacute: 225,
			acirc: 226,
			aelig: 230,
			agrave: 224,
			aring: 229,
			atilde: 227,
			auml: 228,
			ccedil: 231,
			eacute: 233,
			ecirc: 234,
			egrave: 232,
			eth: 240,
			euml: 235,
			iacute: 237,
			icirc: 238,
			igrave: 236,
			iuml: 239,
			ntilde: 241,
			oacute: 243,
			ocirc: 244,
			ograve: 242,
			oslash: 248,
			otilde: 245,
			ouml: 246,
			szlig: 223,
			thorn: 254,
			uacute: 250,
			ucirc: 251,
			ugrave: 249,
			uuml: 252,
			yacute: 253,
			yuml: 255,
			copy: 169,
			reg: 174,
			nbsp: 160,
			iexcl: 161,
			cent: 162,
			pound: 163,
			curren: 164,
			yen: 165,
			brvbar: 166,
			sect: 167,
			uml: 168,
			ordf: 170,
			laquo: 171,
			not: 172,
			shy: 173,
			macr: 175,
			deg: 176,
			plusmn: 177,
			sup1: 185,
			sup2: 178,
			sup3: 179,
			acute: 180,
			micro: 181,
			para: 182,
			middot: 183,
			cedil: 184,
			ordm: 186,
			raquo: 187,
			frac14: 188,
			frac12: 189,
			frac34: 190,
			iquest: 191,
			times: 215,
			divide: 247,
			OElig: 338,
			oelig: 339,
			Scaron: 352,
			scaron: 353,
			Yuml: 376,
			fnof: 402,
			circ: 710,
			tilde: 732,
			Alpha: 913,
			Beta: 914,
			Gamma: 915,
			Delta: 916,
			Epsilon: 917,
			Zeta: 918,
			Eta: 919,
			Theta: 920,
			Iota: 921,
			Kappa: 922,
			Lambda: 923,
			Mu: 924,
			Nu: 925,
			Xi: 926,
			Omicron: 927,
			Pi: 928,
			Rho: 929,
			Sigma: 931,
			Tau: 932,
			Upsilon: 933,
			Phi: 934,
			Chi: 935,
			Psi: 936,
			Omega: 937,
			alpha: 945,
			beta: 946,
			gamma: 947,
			delta: 948,
			epsilon: 949,
			zeta: 950,
			eta: 951,
			theta: 952,
			iota: 953,
			kappa: 954,
			lambda: 955,
			mu: 956,
			nu: 957,
			xi: 958,
			omicron: 959,
			pi: 960,
			rho: 961,
			sigmaf: 962,
			sigma: 963,
			tau: 964,
			upsilon: 965,
			phi: 966,
			chi: 967,
			psi: 968,
			omega: 969,
			thetasym: 977,
			upsih: 978,
			piv: 982,
			ensp: 8194,
			emsp: 8195,
			thinsp: 8201,
			zwnj: 8204,
			zwj: 8205,
			lrm: 8206,
			rlm: 8207,
			ndash: 8211,
			mdash: 8212,
			lsquo: 8216,
			rsquo: 8217,
			sbquo: 8218,
			ldquo: 8220,
			rdquo: 8221,
			bdquo: 8222,
			dagger: 8224,
			Dagger: 8225,
			bull: 8226,
			hellip: 8230,
			permil: 8240,
			prime: 8242,
			Prime: 8243,
			lsaquo: 8249,
			rsaquo: 8250,
			oline: 8254,
			frasl: 8260,
			euro: 8364,
			image: 8465,
			weierp: 8472,
			real: 8476,
			trade: 8482,
			alefsym: 8501,
			larr: 8592,
			uarr: 8593,
			rarr: 8594,
			darr: 8595,
			harr: 8596,
			crarr: 8629,
			lArr: 8656,
			uArr: 8657,
			rArr: 8658,
			dArr: 8659,
			hArr: 8660,
			forall: 8704,
			part: 8706,
			exist: 8707,
			empty: 8709,
			nabla: 8711,
			isin: 8712,
			notin: 8713,
			ni: 8715,
			prod: 8719,
			sum: 8721,
			minus: 8722,
			lowast: 8727,
			radic: 8730,
			prop: 8733,
			infin: 8734,
			ang: 8736,
			and: 8743,
			or: 8744,
			cap: 8745,
			cup: 8746,
			int: 8747,
			there4: 8756,
			sim: 8764,
			cong: 8773,
			asymp: 8776,
			ne: 8800,
			equiv: 8801,
			le: 8804,
			ge: 8805,
			sub: 8834,
			sup: 8835,
			nsub: 8836,
			sube: 8838,
			supe: 8839,
			oplus: 8853,
			otimes: 8855,
			perp: 8869,
			sdot: 8901,
			lceil: 8968,
			rceil: 8969,
			lfloor: 8970,
			rfloor: 8971,
			lang: 9001,
			rang: 9002,
			loz: 9674,
			spades: 9824,
			clubs: 9827,
			hearts: 9829,
			diams: 9830
		}), Object.keys(e.ENTITIES).forEach(function(t) {
			var n = e.ENTITIES[t], r = typeof n == "number" ? String.fromCharCode(n) : n;
			e.ENTITIES[t] = r;
		}), e.STATE) e.STATE[e.STATE[S]] = S;
		x = e.STATE;
		function C(e, t, n) {
			e[t] && e[t](n);
		}
		function w(e) {
			var t = e && e.match(/(?:^|\s)encoding\s*=\s*(['"])([^'"]+)\1/i);
			return t ? t[2] : null;
		}
		function T(e) {
			return e ? e.toLowerCase().replace(/[^a-z0-9]/g, "") : null;
		}
		function ae(e, t) {
			let n = T(e), r = T(t);
			return !n || !r ? !0 : r === "utf16" ? n === "utf16le" || n === "utf16be" : n === r;
		}
		function oe(e, t) {
			if (e.strict && e.encoding && t && t.name === "xml") {
				var n = w(t.body);
				n && !ae(e.encoding, n) && j(e, "XML declaration encoding " + n + " does not match detected stream encoding " + e.encoding.toUpperCase());
			}
		}
		function E(e, t, n) {
			e.textNode && D(e), C(e, t, n);
		}
		function D(e) {
			e.textNode = O(e.opt, e.textNode), e.textNode && C(e, "ontext", e.textNode), e.textNode = "";
		}
		function O(e, t) {
			return e.trim && (t = t.trim()), e.normalize && (t = t.replace(/\s+/g, " ")), t;
		}
		function k(e, t) {
			return D(e), e.trackPosition && (t += "\nLine: " + e.line + "\nColumn: " + e.column + "\nChar: " + e.c), t = Error(t), e.error = t, C(e, "onerror", t), e;
		}
		function A(e) {
			return e.sawRoot && !e.closedRoot && j(e, "Unclosed root tag"), e.state !== x.BEGIN && e.state !== x.BEGIN_WHITESPACE && e.state !== x.TEXT && k(e, "Unexpected end"), D(e), e.c = "", e.closed = !0, C(e, "onend"), n.call(e, e.strict, e.opt), e;
		}
		function j(e, t) {
			if (typeof e != "object" || !(e instanceof n)) throw Error("bad call to strictFail");
			e.strict && k(e, t);
		}
		function M(e) {
			e.strict || (e.tagName = e.tagName[e.looseCase]());
			var t = e.tags[e.tags.length - 1] || e, n = e.tag = {
				name: e.tagName,
				attributes: {}
			};
			e.opt.xmlns && (n.ns = t.ns), e.attribList.length = 0, E(e, "onopentagstart", n);
		}
		function N(e, t) {
			var n = e.indexOf(":") < 0 ? ["", e] : e.split(":"), r = n[0], i = n[1];
			return t && e === "xmlns" && (r = "xmlns", i = ""), {
				prefix: r,
				local: i
			};
		}
		function P(e) {
			if (e.strict || (e.attribName = e.attribName[e.looseCase]()), e.attribList.indexOf(e.attribName) !== -1 || e.tag.attributes.hasOwnProperty(e.attribName)) e.attribName = e.attribValue = "";
			else {
				if (e.opt.xmlns) {
					var t = N(e.attribName, !0), n = t.prefix, r = t.local;
					if (n === "xmlns") {
						if (r === "xml" && e.attribValue !== p) j(e, "xml: prefix must be bound to " + p + "\nActual: " + e.attribValue);
						else if (r === "xmlns" && e.attribValue !== m) j(e, "xmlns: prefix must be bound to " + m + "\nActual: " + e.attribValue);
						else {
							var i = e.tag, a = e.tags[e.tags.length - 1] || e;
							i.ns === a.ns && (i.ns = Object.create(a.ns)), i.ns[r] = e.attribValue;
						}
					}
					e.attribList.push([e.attribName, e.attribValue]);
				} else e.tag.attributes[e.attribName] = e.attribValue, E(e, "onattribute", {
					name: e.attribName,
					value: e.attribValue
				});
				e.attribName = e.attribValue = "";
			}
		}
		function F(e, t) {
			if (e.opt.xmlns) {
				var n = e.tag, r = N(e.tagName);
				n.prefix = r.prefix, n.local = r.local, n.uri = n.ns[r.prefix] || "", n.prefix && !n.uri && (j(e, "Unbound namespace prefix: " + JSON.stringify(e.tagName)), n.uri = r.prefix);
				var i = e.tags[e.tags.length - 1] || e;
				n.ns && i.ns !== n.ns && Object.keys(n.ns).forEach(function(t) {
					E(e, "onopennamespace", {
						prefix: t,
						uri: n.ns[t]
					});
				});
				for (var a = 0, o = e.attribList.length; a < o; a++) {
					var s = e.attribList[a], c = s[0], l = s[1], u = N(c, !0), d = u.prefix, f = u.local, p = d === "" ? "" : n.ns[d] || "", m = {
						name: c,
						value: l,
						prefix: d,
						local: f,
						uri: p
					};
					d && d !== "xmlns" && !p && (j(e, "Unbound namespace prefix: " + JSON.stringify(d)), m.uri = d), e.tag.attributes[c] = m, E(e, "onattribute", m);
				}
				e.attribList.length = 0;
			}
			e.tag.isSelfClosing = !!t, e.sawRoot = !0, e.tags.push(e.tag), E(e, "onopentag", e.tag), t || (e.state = !e.noscript && e.tagName.toLowerCase() === "script" ? x.SCRIPT : x.TEXT, e.tag = null, e.tagName = ""), e.attribName = e.attribValue = "", e.attribList.length = 0;
		}
		function I(e) {
			if (!e.tagName) j(e, "Weird empty close tag."), e.textNode += "</>", e.state = x.TEXT;
			else {
				if (e.script) {
					if (e.tagName !== "script") {
						e.script += "</" + e.tagName + ">", e.tagName = "", e.state = x.SCRIPT;
						return;
					}
					E(e, "onscript", e.script), e.script = "";
				}
				var t = e.tags.length, n = e.tagName;
				e.strict || (n = n[e.looseCase]());
				for (var r = n; t-- && e.tags[t].name !== r;) j(e, "Unexpected close tag");
				if (t < 0) j(e, "Unmatched closing tag: " + e.tagName), e.textNode += "</" + e.tagName + ">", e.state = x.TEXT;
				else {
					e.tagName = n;
					for (var i = e.tags.length; i-- > t;) {
						var a = e.tag = e.tags.pop();
						e.tagName = e.tag.name, E(e, "onclosetag", e.tagName);
						var o = {};
						for (var s in a.ns) o[s] = a.ns[s];
						var c = e.tags[e.tags.length - 1] || e;
						e.opt.xmlns && a.ns !== c.ns && Object.keys(a.ns).forEach(function(t) {
							E(e, "onclosenamespace", {
								prefix: t,
								uri: a.ns[t]
							});
						});
					}
					t === 0 && (e.closedRoot = !0), e.tagName = e.attribValue = e.attribName = "", e.attribList.length = 0, e.state = x.TEXT;
				}
			}
		}
		function L(e) {
			var t = e.entity, n = t.toLowerCase(), r, i = "";
			return e.ENTITIES[t] ? e.ENTITIES[t] : e.ENTITIES[n] ? e.ENTITIES[n] : (t = n, t.charAt(0) === "#" && (t.charAt(1) === "x" ? (t = t.slice(2), r = parseInt(t, 16), i = r.toString(16)) : (t = t.slice(1), r = parseInt(t, 10), i = r.toString(10))), t = t.replace(/^0+/, ""), isNaN(r) || i.toLowerCase() !== t || r < 0 || r > 1114111 || !R(r) ? (j(e, "Invalid character entity"), "&" + e.entity + ";") : String.fromCodePoint(r));
		}
		function R(e) {
			return e === 9 || e === 10 || e === 13 || e >= 32 && e <= 55295 || e >= 57344 && e <= 65533 || e >= 65536 && e <= 1114111;
		}
		function z(e, t) {
			t === "<" ? (e.state = x.OPEN_WAKA, e.startTagPosition = e.position) : v(t) || (j(e, "Non-whitespace before first tag."), e.textNode = t, e.state = x.TEXT);
		}
		function B(e, t) {
			var n = "";
			return t < e.length && (n = e.charAt(t)), n;
		}
		function V(t) {
			var n = this;
			if (this.error) throw this.error;
			if (n.closed) return k(n, "Cannot write after close. Assign an onready handler.");
			if (t === null) return A(n);
			typeof t == "object" && (t = t.toString());
			for (var i = 0, a = ""; a = B(t, i++), n.c = a, a;) switch (n.trackPosition && (n.position++, a === "\n" ? (n.line++, n.column = 0) : n.column++), n.state) {
				case x.BEGIN:
					if (n.state = x.BEGIN_WHITESPACE, a === "﻿") continue;
					z(n, a);
					continue;
				case x.BEGIN_WHITESPACE:
					z(n, a);
					continue;
				case x.TEXT:
					if (n.sawRoot && !n.closedRoot) {
						for (var o = i - 1; a && a !== "<" && a !== "&";) a = B(t, i++), a && n.trackPosition && (n.position++, a === "\n" ? (n.line++, n.column = 0) : n.column++);
						n.textNode += t.substring(o, i - 1);
					}
					a === "<" && !(n.sawRoot && n.closedRoot && !n.strict) ? (n.state = x.OPEN_WAKA, n.startTagPosition = n.position) : (v(a) || n.sawRoot && !n.closedRoot || j(n, "Text data outside of root node."), a === "&" ? n.state = x.TEXT_ENTITY : n.textNode += a);
					continue;
				case x.SCRIPT:
					a === "<" ? n.state = x.SCRIPT_ENDING : n.script += a;
					continue;
				case x.SCRIPT_ENDING:
					a === "/" ? n.state = x.CLOSE_TAG : (n.script += "<" + a, n.state = x.SCRIPT);
					continue;
				case x.OPEN_WAKA:
					if (a === "!") n.state = x.SGML_DECL, n.sgmlDecl = "";
					else if (!v(a)) {
						if (b(h, a)) n.state = x.OPEN_TAG, n.tagName = a;
						else if (a === "/") n.state = x.CLOSE_TAG, n.tagName = "";
						else if (a === "?") n.state = x.PROC_INST, n.procInstName = n.procInstBody = "";
						else {
							if (j(n, "Unencoded <"), n.startTagPosition + 1 < n.position) {
								var s = n.position - n.startTagPosition;
								a = Array(s).join(" ") + a;
							}
							n.textNode += "<" + a, n.state = x.TEXT;
						}
					}
					continue;
				case x.SGML_DECL:
					if (n.sgmlDecl + a === "--") {
						n.state = x.COMMENT, n.comment = "", n.sgmlDecl = "";
						continue;
					}
					n.doctype && n.doctype !== !0 && n.sgmlDecl ? (n.state = x.DOCTYPE_DTD, n.doctype += "<!" + n.sgmlDecl + a, n.sgmlDecl = "") : d.test(n.sgmlDecl + a) ? (E(n, "onopencdata"), n.state = x.CDATA, n.sgmlDecl = "", n.cdata = "") : f.test(n.sgmlDecl + a) ? (n.state = x.DOCTYPE, (n.doctype || n.sawRoot) && j(n, "Inappropriately located doctype declaration"), n.doctype = "", n.sgmlDecl = "") : a === ">" ? (E(n, "onsgmldeclaration", n.sgmlDecl), n.sgmlDecl = "", n.state = x.TEXT) : (y(a) && (n.state = x.SGML_DECL_QUOTED), n.sgmlDecl += a);
					continue;
				case x.SGML_DECL_QUOTED:
					a === n.q && (n.state = x.SGML_DECL, n.q = ""), n.sgmlDecl += a;
					continue;
				case x.DOCTYPE:
					a === ">" ? (n.state = x.TEXT, E(n, "ondoctype", n.doctype), n.doctype = !0) : (n.doctype += a, a === "[" ? n.state = x.DOCTYPE_DTD : y(a) && (n.state = x.DOCTYPE_QUOTED, n.q = a));
					continue;
				case x.DOCTYPE_QUOTED:
					n.doctype += a, a === n.q && (n.q = "", n.state = x.DOCTYPE);
					continue;
				case x.DOCTYPE_DTD:
					a === "]" ? (n.doctype += a, n.state = x.DOCTYPE) : a === "<" ? (n.state = x.OPEN_WAKA, n.startTagPosition = n.position) : y(a) ? (n.doctype += a, n.state = x.DOCTYPE_DTD_QUOTED, n.q = a) : n.doctype += a;
					continue;
				case x.DOCTYPE_DTD_QUOTED:
					n.doctype += a, a === n.q && (n.state = x.DOCTYPE_DTD, n.q = "");
					continue;
				case x.COMMENT:
					a === "-" ? n.state = x.COMMENT_ENDING : n.comment += a;
					continue;
				case x.COMMENT_ENDING:
					a === "-" ? (n.state = x.COMMENT_ENDED, n.comment = O(n.opt, n.comment), n.comment && E(n, "oncomment", n.comment), n.comment = "") : (n.comment += "-" + a, n.state = x.COMMENT);
					continue;
				case x.COMMENT_ENDED:
					a === ">" ? n.state = n.doctype && n.doctype !== !0 ? x.DOCTYPE_DTD : x.TEXT : (j(n, "Malformed comment"), n.comment += "--" + a, n.state = x.COMMENT);
					continue;
				case x.CDATA:
					for (var o = i - 1; a && a !== "]";) a = B(t, i++), a && n.trackPosition && (n.position++, a === "\n" ? (n.line++, n.column = 0) : n.column++);
					n.cdata += t.substring(o, i - 1), a === "]" && (n.state = x.CDATA_ENDING);
					continue;
				case x.CDATA_ENDING:
					a === "]" ? n.state = x.CDATA_ENDING_2 : (n.cdata += "]" + a, n.state = x.CDATA);
					continue;
				case x.CDATA_ENDING_2:
					a === ">" ? (n.cdata && E(n, "oncdata", n.cdata), E(n, "onclosecdata"), n.cdata = "", n.state = x.TEXT) : a === "]" ? n.cdata += "]" : (n.cdata += "]]" + a, n.state = x.CDATA);
					continue;
				case x.PROC_INST:
					a === "?" ? n.state = x.PROC_INST_ENDING : v(a) ? n.state = x.PROC_INST_BODY : n.procInstName += a;
					continue;
				case x.PROC_INST_BODY:
					if (!n.procInstBody && v(a)) continue;
					a === "?" ? n.state = x.PROC_INST_ENDING : n.procInstBody += a;
					continue;
				case x.PROC_INST_ENDING:
					if (a === ">") {
						let e = {
							name: n.procInstName,
							body: n.procInstBody
						};
						oe(n, e), E(n, "onprocessinginstruction", e), n.procInstName = n.procInstBody = "", n.state = x.TEXT;
					} else n.procInstBody += "?" + a, n.state = x.PROC_INST_BODY;
					continue;
				case x.OPEN_TAG:
					b(g, a) ? n.tagName += a : (M(n), a === ">" ? F(n) : a === "/" ? n.state = x.OPEN_TAG_SLASH : (v(a) || j(n, "Invalid character in tag name"), n.state = x.ATTRIB));
					continue;
				case x.OPEN_TAG_SLASH:
					a === ">" ? (F(n, !0), I(n)) : (j(n, "Forward-slash in opening tag not followed by >"), n.state = x.ATTRIB);
					continue;
				case x.ATTRIB:
					if (v(a)) continue;
					a === ">" ? F(n) : a === "/" ? n.state = x.OPEN_TAG_SLASH : b(h, a) ? (n.attribName = a, n.attribValue = "", n.state = x.ATTRIB_NAME) : j(n, "Invalid attribute name");
					continue;
				case x.ATTRIB_NAME:
					a === "=" ? n.state = x.ATTRIB_VALUE : a === ">" ? (j(n, "Attribute without value"), n.attribValue = n.attribName, P(n), F(n)) : v(a) ? n.state = x.ATTRIB_NAME_SAW_WHITE : b(g, a) ? n.attribName += a : j(n, "Invalid attribute name");
					continue;
				case x.ATTRIB_NAME_SAW_WHITE:
					if (a === "=") n.state = x.ATTRIB_VALUE;
					else if (v(a)) continue;
					else j(n, "Attribute without value"), n.tag.attributes[n.attribName] = "", n.attribValue = "", E(n, "onattribute", {
						name: n.attribName,
						value: ""
					}), n.attribName = "", a === ">" ? F(n) : b(h, a) ? (n.attribName = a, n.state = x.ATTRIB_NAME) : (j(n, "Invalid attribute name"), n.state = x.ATTRIB);
					continue;
				case x.ATTRIB_VALUE:
					if (v(a)) continue;
					y(a) ? (n.q = a, n.state = x.ATTRIB_VALUE_QUOTED) : (n.opt.unquotedAttributeValues || k(n, "Unquoted attribute value"), n.state = x.ATTRIB_VALUE_UNQUOTED, n.attribValue = a);
					continue;
				case x.ATTRIB_VALUE_QUOTED:
					if (a !== n.q) {
						a === "&" ? n.state = x.ATTRIB_VALUE_ENTITY_Q : n.attribValue += a;
						continue;
					}
					P(n), n.q = "", n.state = x.ATTRIB_VALUE_CLOSED;
					continue;
				case x.ATTRIB_VALUE_CLOSED:
					v(a) ? n.state = x.ATTRIB : a === ">" ? F(n) : a === "/" ? n.state = x.OPEN_TAG_SLASH : b(h, a) ? (j(n, "No whitespace between attributes"), n.attribName = a, n.attribValue = "", n.state = x.ATTRIB_NAME) : j(n, "Invalid attribute name");
					continue;
				case x.ATTRIB_VALUE_UNQUOTED:
					if (!re(a)) {
						a === "&" ? n.state = x.ATTRIB_VALUE_ENTITY_U : n.attribValue += a;
						continue;
					}
					P(n), a === ">" ? F(n) : n.state = x.ATTRIB;
					continue;
				case x.CLOSE_TAG:
					if (n.tagName) a === ">" ? I(n) : b(g, a) ? n.tagName += a : n.script ? (n.script += "</" + n.tagName + a, n.tagName = "", n.state = x.SCRIPT) : (v(a) || j(n, "Invalid tagname in closing tag"), n.state = x.CLOSE_TAG_SAW_WHITE);
					else {
						if (v(a)) continue;
						ie(h, a) ? n.script ? (n.script += "</" + a, n.state = x.SCRIPT) : j(n, "Invalid tagname in closing tag.") : n.tagName = a;
					}
					continue;
				case x.CLOSE_TAG_SAW_WHITE:
					if (v(a)) continue;
					a === ">" ? I(n) : j(n, "Invalid characters in closing tag");
					continue;
				case x.TEXT_ENTITY:
				case x.ATTRIB_VALUE_ENTITY_Q:
				case x.ATTRIB_VALUE_ENTITY_U:
					var c, l;
					switch (n.state) {
						case x.TEXT_ENTITY:
							c = x.TEXT, l = "textNode";
							break;
						case x.ATTRIB_VALUE_ENTITY_Q:
							c = x.ATTRIB_VALUE_QUOTED, l = "attribValue";
							break;
						case x.ATTRIB_VALUE_ENTITY_U: c = x.ATTRIB_VALUE_UNQUOTED, l = "attribValue";
					}
					if (a === ";") {
						var u = L(n);
						n.opt.unparsedEntities && !Object.values(e.XML_ENTITIES).includes(u) ? ((n.entityCount += 1) > n.opt.maxEntityCount && k(n, "Parsed entity count exceeds max entity count"), (n.entityDepth += 1) > n.opt.maxEntityDepth && k(n, "Parsed entity depth exceeds max entity depth"), n.entity = "", n.state = c, n.write(u), --n.entityDepth) : (n[l] += u, n.entity = "", n.state = c);
					} else b(n.entity.length ? _ : te, a) ? n.entity += a : (j(n, "Invalid character in entity name"), n[l] += "&" + n.entity + a, n.entity = "", n.state = c);
					continue;
				default: throw Error(n, "Unknown state: " + n.state);
			}
			return n.position >= n.bufferCheckPosition && r(n), n;
		}
		/* istanbul ignore next */
		String.fromCodePoint || (function() {
			var e = String.fromCharCode, t = Math.floor, n = function() {
				var n = 16384, r = [], i, a, o = -1, s = arguments.length;
				if (!s) return "";
				for (var c = ""; ++o < s;) {
					var l = Number(arguments[o]);
					if (!isFinite(l) || l < 0 || l > 1114111 || t(l) !== l) throw RangeError("Invalid code point: " + l);
					l <= 65535 ? r.push(l) : (l -= 65536, i = (l >> 10) + 55296, a = l % 1024 + 56320, r.push(i, a)), (o + 1 === s || r.length > n) && (c += e.apply(null, r), r.length = 0);
				}
				return c;
			};
			/* istanbul ignore next */
			Object.defineProperty ? Object.defineProperty(String, "fromCodePoint", {
				value: n,
				configurable: !0,
				writable: !0
			}) : String.fromCodePoint = n;
		})();
	})(e === void 0 ? n.sax = {} : e);
})))(), 1), re = {
	"http://www.w3.org/2000/svg": {
		ext: "svg",
		mime: "image/svg+xml"
	},
	"http://www.w3.org/1999/xhtml": {
		ext: "xhtml",
		mime: "application/xhtml+xml"
	},
	"http://www.opengis.net/kml/2.2": {
		ext: "kml",
		mime: "application/vnd.google-earth.kml+xml"
	},
	"http://www.opengis.net/gml": {
		ext: "gml",
		mime: "application/gml+xml"
	}
}, b = {
	rss: {
		ext: "rss",
		mime: "application/rss+xml"
	},
	"score-partwise": {
		ext: "musicxml",
		mime: "application/vnd.recordare.musicxml+xml"
	},
	svg: {
		ext: "svg",
		mime: "image/svg+xml"
	}
}, ie = class {
	constructor(e) {
		this.options = e ?? {}, this.firstTag = !0, this.onEnd = !1, this.parser = y.default.parser(!0, { xmlns: !0 }), this.nesting = 0, this.parser.onerror = (e) => {
			e.message.startsWith("Invalid character entity") || (this.fileType = void 0, this.onEnd = !0);
		}, this.parser.onopentag = (e) => {
			++this.nesting, this.firstTag && !this.onEnd && (this.firstTag = !1, e.uri ? this.fileType = re[e.uri] : e.name && (this.fileType = b[e.name.toLowerCase()]), this.fileType && !this.options.fullScan && (this.onEnd = !0));
		}, this.parser.onclosetag = () => {
			--this.nesting;
		};
	}
	write(e) {
		this.parser.write(e);
	}
	close() {
		this.parser.close(), this.onEnd = !0;
	}
	isValid() {
		return this.nesting === 0;
	}
};
// node_modules/is-svg/index.js
function x(e, { validate: t = !0 } = {}) {
	if (typeof e != "string") throw TypeError(`Expected a \`string\`, got \`${typeof e}\``);
	if (e = e.trim(), e.length === 0) return !1;
	let n = new ie({ fullScan: t });
	if (t) {
		if (n.write(e), !n.isValid()) return !1;
	} else {
		let t = 0;
		for (; e.length > t && !n.onEnd;) n.write(e.slice(t, Math.min(t + 128, e.length))), t += 128;
	}
	return n.fileType?.ext === "svg";
}
// node_modules/@nextcloud/files/dist/ui/sidebar/SidebarAction.mjs
function S(e) {
	C(e), i.filesSidebarActions ??= /* @__PURE__ */ new Map(), i.filesSidebarActions.has(e.id) ? o.warn(`Sidebar action with id "${e.id}" already registered. Skipping.`) : (i.filesSidebarActions.set(e.id, e), o.debug(`New sidebar action with id "${e.id}" registered.`));
}
function C(e) {
	if (typeof e != "object") throw Error("Sidebar action is not an object");
	if (!e.id || typeof e.id != "string" || e.id !== CSS.escape(e.id)) throw Error("Sidebar actions need to have an id conforming to the HTML id attribute specifications");
	if (!e.displayName || typeof e.displayName != "function") throw Error("Sidebar actions need to have a displayName function");
	if (!e.iconSvgInline || typeof e.iconSvgInline != "function") throw Error("Sidebar actions need to have a iconSvgInline function");
	if (!e.enabled || typeof e.enabled != "function") throw Error("Sidebar actions need to have an enabled function");
	if (!e.onClick || typeof e.onClick != "function") throw Error("Sidebar actions need to have an onClick function");
}
// node_modules/@nextcloud/files/dist/ui/sidebar/SidebarTab.mjs
function w(e) {
	T(e), i.filesSidebarTabs ??= /* @__PURE__ */ new Map(), i.filesSidebarTabs.has(e.id) ? o.warn(`Sidebar tab with id "${e.id}" already registered. Skipping.`) : (i.filesSidebarTabs.set(e.id, e), o.debug(`New sidebar tab with id "${e.id}" registered.`));
}
function T(e) {
	if (typeof e != "object") throw Error("Sidebar tab is not an object");
	if (!e.id || typeof e.id != "string" || e.id !== CSS.escape(e.id)) throw Error("Sidebar tabs need to have an id conforming to the HTML id attribute specifications");
	if (!e.tagName || typeof e.tagName != "string") throw Error("Sidebar tabs need to have the tagName name set");
	if (!e.tagName.match(/^[a-z][a-z0-9-_]+$/)) throw Error("Sidebar tab \"tagName\" is invalid");
	if (!e.displayName || typeof e.displayName != "string") throw Error("Sidebar tabs need to have a name set");
	if (typeof e.iconSvgInline != "string" || !x(e.iconSvgInline)) throw Error("Sidebar tabs need to have an valid SVG icon");
	if (typeof e.order != "number") throw Error("Sidebar tabs need to have a numeric order set");
	if (e.enabled && typeof e.enabled != "function") throw Error("Sidebar tab \"enabled\" is not a function");
	if (e.onInit && typeof e.onInit != "function") throw Error("Sidebar tab \"onInit\" is not a function");
}
// node_modules/@nextcloud/files/dist/ui/sidebar/Sidebar.mjs
var ae = class {
	get #e() {
		return window.OCA?.Files?._sidebar?.();
	}
	get available() {
		return !!this.#e;
	}
	get isOpen() {
		return this.#e?.isOpen ?? !1;
	}
	get activeTab() {
		return this.#e?.activeTab;
	}
	get node() {
		return this.#e?.node;
	}
	open(e, t) {
		this.#e?.open(e, t);
	}
	close() {
		this.#e?.close();
	}
	setActiveTab(e) {
		this.#e?.setActiveTab(e);
	}
	setFullScreenMode(e) {
		this.#e?.setFullScreenMode(e);
	}
	mount(e) {
		let t = window.OCA?.Files?._mountSidebar;
		t === void 0 ? o.error("Cannot render the sidebar as it was not loaded for this page, see the `LoadSidebar` event.") : t(e);
	}
	registerTab(e) {
		w(e);
	}
	getTabs(e) {
		return this.#e?.getTabs(e) ?? [];
	}
	getActions(e) {
		return this.#e?.getActions(e) ?? [];
	}
	registerAction(e) {
		S(e);
	}
};
function oe() {
	return new ae();
}
var E = {
	inPlatform: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#dff6dd\"/><path d=\"M4.3 8.2l2.4 2.4 5-5\" fill=\"none\" stroke=\"#107c10\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>",
	vertrouwelijk: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#ebe5f8\"/><g transform=\"translate(2.6 2.6) scale(0.45)\"><rect x=\"5\" y=\"10.5\" width=\"14\" height=\"10\" rx=\"2\" fill=\"#5b3fa6\"/><path d=\"M8 10.5V8a4 4 0 0 1 8 0v2.5\" fill=\"none\" stroke=\"#5b3fa6\" stroke-width=\"2.2\"/></g></svg>\n",
	voorstellen: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#dcedef\"/><g transform=\"translate(2.6 2.6) scale(0.45)\"><path d=\"M4 6.5l1.8 1.8L9 5M4 12.5l1.8 1.8L9 11M4 18.5l1.8 1.8L9 17M12.5 7H20M12.5 13H20M12.5 19H20\" fill=\"none\" stroke=\"#0d6470\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>\n",
	legalHold: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#fbe3e0\"/><g transform=\"translate(2.6 2.6) scale(0.45)\"><path d=\"M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8\" fill=\"none\" stroke=\"#a8261d\" stroke-width=\"2.4\" stroke-linecap=\"round\"/></g></svg>\n",
	bewaartermijn: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#fbefd6\"/><g transform=\"translate(2.6 2.6) scale(0.45)\"><path d=\"M6.5 3h11M6.5 21h11M7.5 3c0 5 9 5 9 9s-9 4-9 9M16.5 3c0 5-9 5-9 9s9 4 9 9\" fill=\"none\" stroke=\"#8f5400\" stroke-width=\"2.2\" stroke-linecap=\"round\"/></g></svg>\n",
	vergrendeld: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#eceff0\"/><g transform=\"translate(2.6 2.6) scale(0.45)\"><rect x=\"5\" y=\"10.5\" width=\"14\" height=\"10\" rx=\"2\" fill=\"#5f6b70\"/><path d=\"M8 10.5V8a4 4 0 0 1 8 0v2.5\" fill=\"none\" stroke=\"#5f6b70\" stroke-width=\"2.2\"/></g></svg>\n",
	persoonlijk: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><rect x=\"0.5\" y=\"0.5\" width=\"15\" height=\"15\" rx=\"3.5\" fill=\"#eceff0\"/><g transform=\"translate(2.6 2.6) scale(0.45)\"><circle cx=\"12\" cy=\"8\" r=\"4\" fill=\"#5f6b70\"/><path d=\"M4 21c0-4.5 3.6-7 8-7s8 2.5 8 7z\" fill=\"#5f6b70\"/></g></svg>\n",
	onvolledig: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 16 16\"><g transform=\"translate(2.6 2.6) scale(0.45)\"><path d=\"M12 3l10 18H2z\" fill=\"#8f5400\"/><path d=\"M12 10v5M12 17.5v.5\" stroke=\"#fff\" stroke-width=\"2\" stroke-linecap=\"round\"/></g></svg>\n"
}, D = [
	["vertrouwelijk", "Vertrouwelijk"],
	["voorstellen", "Een wijzigingsvoorstel wacht op beoordeling"],
	["legalHold", "Legal hold: niet vernietigen, ook niet na de bewaartermijn"],
	["bewaartermijn", "Onder bewaartermijn: de opslag houdt het vast"],
	["vergrendeld", "Vergrendeld door de status"],
	["persoonlijk", "Persoonlijk"],
	["onvolledig", "Nog metadateren"]
];
function O(e) {
	let t = e?.attributes?.["metadata-oa-kenmerken"];
	if (typeof t != "string" || !t) return {};
	try {
		return JSON.parse(t);
	} catch {
		return {};
	}
}
function k(e) {
	let t = O(e);
	return !t.identificatie || t.vernietigd ? [] : [{
		kenmerk: "inPlatform",
		uitleg: [
			"In het platform",
			t.aggregatie ? String(t.aggregatie) : t.objecttype ? String(t.objecttype) : "",
			t.versie ? `versie ${t.versie}` : "",
			t.status ? String(t.status) : "",
			t.classificatie ? `klasse ${String(t.classificatie).split(" ")[0]}` : ""
		].filter(Boolean).join(" · ")
	}, ...D.filter(([e]) => t[e]).map(([e, n]) => ({
		kenmerk: e,
		uitleg: e === "vergrendeld" && t.status ? `${n} (${t.status})` : n
	}))];
}
// src/main.ts
var A = "officeassistent", j = "officeassistent", M = v(A, "basis", ""), N = M ? new URL(M).origin : "", P = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M12 2 3 6v6c0 5 3.8 9.7 9 10 5.2-.3 9-5 9-10V6l-9-4zm-1 14.5-3.5-3.5 1.4-1.4 2.1 2.1 4.6-4.6 1.4 1.4-6 6z\"/></svg>", F = "DAV:", I = "http://owncloud.org/ns", L = "http://nextcloud.org/ns", R = /* @__PURE__ */ new Map(), z = /* @__PURE__ */ new Map();
function B(e = {}) {
	return {
		requesttoken: r() ?? "",
		"X-Requested-With": "XMLHttpRequest",
		...e
	};
}
function V() {
	return `${location.origin}${window.OC?.webroot ?? ""}/remote.php/dav/files/${encodeURIComponent(a()?.uid ?? "")}`;
}
var se = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="${I}" xmlns:nc="${L}"><d:prop>
<d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/><oc:fileid/><oc:permissions/><oc:size/>
<nc:metadata-oa-afdruk/><nc:metadata-oa-kenmerken/>
</d:prop></d:propfind>`;
async function H(e, t) {
	let n = await fetch(e, {
		method: "PROPFIND",
		headers: B({
			Depth: String(t),
			"Content-Type": "application/xml"
		}),
		body: se
	});
	if (!n.ok) throw W(n.status, "De map of het bestand kon niet worden gelezen");
	return ue(await n.text());
}
var ce = (e) => e.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function le(e, t) {
	let n = e.map((e) => `<d:like><d:prop><d:displayname/></d:prop><d:literal>%${ce(e.replace(/[%_]/g, ""))}%</d:literal></d:like>`), r = n.length === 1 ? n[0] : `<d:and>${n.join("")}</d:and>`, i = `<?xml version="1.0"?>
<d:searchrequest xmlns:d="DAV:" xmlns:oc="${I}" xmlns:nc="${L}"><d:basicsearch>
<d:select><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/><oc:fileid/><oc:permissions/><oc:size/><nc:metadata-oa-afdruk/><nc:metadata-oa-kenmerken/></d:prop></d:select>
<d:from><d:scope><d:href>/files/${encodeURIComponent(a()?.uid ?? "")}</d:href><d:depth>infinity</d:depth></d:scope></d:from>
<d:where>${r}</d:where>
<d:orderby><d:order><d:prop><d:getlastmodified/></d:prop><d:descending/></d:order></d:orderby>
<d:limit><d:nresults>${t}</d:nresults></d:limit>
</d:basicsearch></d:searchrequest>`, o = `${location.origin}${window.OC?.webroot ?? ""}/remote.php/dav/`, s = await fetch(o, {
		method: "SEARCH",
		headers: B({ "Content-Type": "text/xml" }),
		body: i
	});
	if (!s.ok) throw W(s.status, "Zoeken in Nextcloud lukte niet");
	return ue(await s.text());
}
function ue(e) {
	let t = new DOMParser().parseFromString(e, "application/xml"), n = V(), r = [];
	for (let e of Array.from(t.getElementsByTagNameNS(F, "response"))) {
		let t = e.getElementsByTagNameNS(F, "href")[0]?.textContent ?? "", i = (t, n) => {
			for (let r of Array.from(e.getElementsByTagNameNS(F, "propstat"))) {
				if (!/ 200 /.test(r.getElementsByTagNameNS(F, "status")[0]?.textContent ?? "")) continue;
				let e = r.getElementsByTagNameNS(t, n)[0];
				if (e) return e;
			}
			return null;
		}, a = new URL(t, location.origin).href, o = decodeURIComponent(new URL(a).pathname.slice(new URL(n).pathname.length)).replace(/\/$/, "") || "/", s = !!i(F, "resourcetype")?.getElementsByTagNameNS(F, "collection").length, c = i(I, "permissions")?.textContent ?? "", l = o === "/" ? "Alle bestanden" : o.split("/").pop(), u = {
			id: i(I, "fileid")?.textContent ?? a,
			naam: l,
			map: o.split("/").slice(0, -1).join("/") || "/",
			isMap: s,
			grootte: Number(i(I, "size")?.textContent ?? i(F, "getcontentlength")?.textContent ?? 0),
			gewijzigd: Math.floor(Date.parse(i(F, "getlastmodified")?.textContent ?? "") / 1e3) || 0,
			schrijfbaar: s ? /[NC]/.test(c) : c.includes("W"),
			metadata: {
				afdruk: i(L, "metadata-oa-afdruk")?.textContent || null,
				kenmerken: i(L, "metadata-oa-kenmerken")?.textContent || null
			},
			bron: a,
			etag: i(F, "getetag")?.textContent ?? void 0
		};
		R.set(u.id, u), r.push(u);
	}
	return r;
}
var U = class extends Error {
	status;
	constructor(e, t) {
		super(t), this.status = e;
	}
};
function W(e, t) {
	return e === 403 ? new U(403, `${t}: je hebt er geen rechten voor.`) : e === 404 ? new U(404, `${t}: het bestaat niet meer.`) : e === 412 ? new U(409, "Het bestand is intussen gewijzigd, door iemand anders of in een editor. Kies het opnieuw; de assistent leest dan de nieuwe versie.") : e === 423 ? new U(423, "Het bestand is vergrendeld (open in een editor of door iemand anders).") : e === 507 ? new U(507, "Er is geen ruimte meer in je Nextcloud.") : new U(e || 500, `${t} (Nextcloud gaf fout ${e}).`);
}
function G(e) {
	let t = R.get(e);
	if (!t) throw new U(404, "Dit bestand hoort niet (meer) bij de selectie.");
	return t;
}
var K = /\.(docx|docm|xlsx|xlsm|pptx|pptm|odt|ods|odp|pdf|txt|md|csv)$/i, de = {
	afdruk: "oa-afdruk",
	kenmerken: "oa-kenmerken"
}, fe = {
	async selectie() {
		let e = J;
		if (!e) return {
			programma: ge(),
			os: navigator.platform,
			module: Y,
			items: []
		};
		let t;
		if (e.node.type === _.Folder) {
			let [n, ...r] = await H(e.node.source, 1);
			t = [n, ...r.filter((e) => !e.naam.startsWith(".") && (e.isMap ? !!e.metadata.afdruk : K.test(e.naam)))];
		} else if (e.meer.length > 1) {
			let n = await H(e.meer[0].source.replace(/\/[^/]+$/, ""), 1), r = new Set(e.meer.map((e) => String(e.fileid)));
			t = n.slice(1).filter((e) => r.has(e.id));
		} else t = await H(e.node.source, 0);
		for (let t of [e.node, ...e.meer]) t.fileid && z.set(String(t.fileid), t);
		let n = Y;
		return Y = null, {
			programma: ge(),
			os: navigator.platform,
			module: n,
			items: t.map(q)
		};
	},
	async lees(e) {
		let t = G(e), n = await fetch(t.bron, { headers: B() });
		if (!n.ok) throw W(n.status, "Het bestand kon niet worden gelezen");
		return t.etag = n.headers.get("etag") ?? t.etag, await n.arrayBuffer();
	},
	async schrijf(e, t) {
		let n = G(e), r = await fetch(n.bron, {
			method: "PUT",
			headers: B(n.etag ? { "If-Match": n.etag } : {}),
			body: t
		});
		if (!r.ok) throw W(r.status, "Het bestand kon niet worden opgeslagen");
		n.etag = r.headers.get("etag") ?? r.headers.get("oc-etag") ?? void 0, n.grootte = t.length, me(e, {
			size: t.length,
			mtime: /* @__PURE__ */ new Date()
		});
	},
	async zetMetadata(e, t, n) {
		let r = G(e), i = de[t], a = await fetch(s("apps/officeassistent/api/v1/metadata/{id}", { id: e }), {
			method: "PUT",
			headers: B({
				"OCS-APIRequest": "true",
				"Content-Type": "application/json",
				Accept: "application/json"
			}),
			body: JSON.stringify({
				sleutel: i,
				waarde: n
			})
		});
		if (!a.ok) throw W(a.status, "De metadata kon niet worden opgeslagen");
		r.metadata[t] = n, r.isMap && t === "afdruk" && await pe(r, n), me(e, { [`metadata-${i}`]: n ?? void 0 });
	},
	async inhoud(e) {
		return (await H(G(e).bron, 1)).slice(1).map(q);
	},
	async mapVan(e) {
		let t = G(e).bron.replace(/\/$/, ""), n = V();
		for (let e = 0; e < 6 && (t = t.replace(/\/[^/]+$/, ""), !(t.length < n.length)); e++) {
			let [e] = await H(t, 0).catch(() => []);
			if (!e) break;
			try {
				let t = e.metadata.afdruk ? JSON.parse(e.metadata.afdruk) : null;
				if (t?.identificatie) return {
					identificatie: t.identificatie,
					naam: e.naam
				};
			} catch {}
			if (t === n) break;
		}
		return null;
	},
	async verwijder(e) {
		let t = G(e), r = await fetch(t.bron, {
			method: "DELETE",
			headers: B()
		});
		if (!r.ok && r.status !== 404) throw W(r.status, "Het bestand kon niet worden verwijderd");
		let i = z.get(e);
		i && n("files:node:deleted", i);
	},
	async tonen(e) {
		he(G(e), !1);
	},
	async openen(e) {
		he(G(e), !0);
	},
	async zoek(e, t, n) {
		let r = Math.min(Math.max(Number(n) || 50, 1), 200), i = await le(e.map((e) => String(e).toLowerCase()).filter(Boolean).slice(0, 10), r + 1), a = t.map((e) => String(e).toLowerCase()).filter(Boolean);
		return {
			items: i.filter((e) => (e.isMap || K.test(e.naam)) && !a.some((t) => e.naam.toLowerCase().includes(t))).slice(0, r).map(q),
			compleet: i.length <= r
		};
	}
};
function q({ bron: e, etag: t, ...n }) {
	return n;
}
async function pe(e, t) {
	let n = `${e.bron.replace(/\/$/, "")}/.oa-map`;
	if (t === null) {
		await fetch(n, {
			method: "DELETE",
			headers: B()
		}).catch(() => void 0);
		return;
	}
	let r = JSON.parse(t), i = Object.fromEntries([
		"identificatie",
		"versie",
		"objecttype",
		"objecttypeVersie",
		"model"
	].filter((e) => r[e] != null && r[e] !== "").map((e) => [e, r[e]]));
	await fetch(n, {
		method: "PUT",
		headers: B({ "Content-Type": "application/json" }),
		body: `${JSON.stringify(i, null, 1)}\n`
	}).catch(() => void 0);
}
function me(e, t) {
	let r = z.get(e);
	if (r) try {
		r.update(t), n("files:node:updated", r);
	} catch {}
}
function he(e, t) {
	let n = window.OCP?.Files?.Router, r = {
		dir: e.isMap ? `${e.map}/${e.naam}`.replace(/^\/\//, "/") : e.map,
		...t && !e.isMap ? { openfile: "true" } : {}
	};
	n ? n.goToRoute(null, {
		view: "files",
		fileid: e.id
	}, r) : location.href = `${window.OC?.webroot ?? ""}/index.php/f/${e.id}${t ? "?openfile=true" : ""}`;
}
function ge() {
	let e = window.OC?.config;
	return `Nextcloud ${e?.versionstring ?? e?.version ?? ""} (Bestanden)`.replace(/\s+/g, " ");
}
var J = null, Y = null, X = [], Z = null;
window.addEventListener("message", async (e) => {
	if (!Z || e.source !== Z.contentWindow || e.origin !== N) return;
	let t = e.data;
	if (t?.oa !== "bron" || typeof t.id != "number" || !t.methode || !(t.methode in fe)) return;
	let n = (e, n = []) => Z?.contentWindow?.postMessage({
		oa: "bron-antwoord",
		id: t.id,
		...e
	}, N, n);
	try {
		let e = await fe[t.methode](...t.args ?? []);
		n({
			ok: !0,
			waarde: e
		}, e instanceof ArrayBuffer ? [e] : []);
	} catch (e) {
		n({
			ok: !1,
			status: e.status ?? 500,
			melding: e.message
		});
	}
});
function _e(e, t = []) {
	let n = J && J.node.source === e.source && J.meer.length === t.length && J.meer.every((e, n) => e.source === t[n]?.source);
	J = {
		node: e,
		meer: t
	}, (!n || Y) && Z?.contentWindow?.postMessage({
		oa: "selectie",
		module: Y ?? void 0
	}, N);
}
var ve = "officeassistent.voorbeeld", Q = "oa-zonder-voorbeeld";
function ye() {
	try {
		return localStorage.getItem(ve) === "ja";
	} catch {
		return !1;
	}
}
function be(e) {
	try {
		e ? localStorage.setItem(ve, "ja") : localStorage.removeItem(ve);
	} catch {}
}
if (!document.getElementById("officeassistent-stijl")) {
	let e = document.createElement("style");
	e.id = "officeassistent-stijl", e.textContent = `
.app-sidebar.${Q} .app-sidebar-header__figure { display: none !important; }
.app-sidebar.${Q} .app-sidebar-header__desc { padding-inline-end: calc(var(--default-clickable-area, 34px) + var(--app-sidebar-close-button-offset, 8px) + 4px) !important; }
officeassistent-zijbalk { display: flex; flex-direction: column; }
officeassistent-zijbalk .oa-wissel { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding: 2px 4px 4px; }
officeassistent-zijbalk .oa-wissel span { color: var(--color-text-maxcontrast); font-size: 0.9em; margin-inline-end: auto; }
officeassistent-zijbalk .oa-wissel button { min-height: 30px; padding: 2px 10px; border-radius: var(--border-radius-element, 8px); border: 1px solid var(--color-border-maxcontrast); background: var(--color-main-background); color: var(--color-main-text); cursor: pointer; font: inherit; }
officeassistent-zijbalk .oa-wissel button:hover { background: var(--color-background-hover); }
officeassistent-zijbalk .oa-wissel button:focus-visible { outline: 2px solid var(--color-primary-element); outline-offset: 2px; }
officeassistent-zijbalk iframe { border: 0; width: 100%; display: block; flex: none; }
`, document.head.append(e);
}
var xe = class extends HTMLElement {
	_node = null;
	_actief = !1;
	knop = null;
	uitleg = null;
	waarnemer = null;
	pas = () => this.pasHoogteAan();
	set node(e) {
		this._node = e;
		let t = X.some((t) => t.source === e.source) ? X : [];
		t.length || (X = []), _e(e, t), requestAnimationFrame(() => this.toon());
	}
	get node() {
		return this._node;
	}
	set active(e) {
		this._actief = e, this.toon();
	}
	get active() {
		return this._actief;
	}
	zijbalk() {
		return this.closest(".app-sidebar") ?? document.querySelector(".app-sidebar");
	}
	toon() {
		let e = this.zijbalk(), t = ye(), n = this._actief && this.isConnected && !t;
		e?.classList.toggle(Q, n);
		let r = !!e?.querySelector(".app-sidebar-header__figure");
		this.knop && (this.knop.hidden = !r, this.knop.textContent = t ? "Assistent tonen" : "Voorbeeld tonen", this.knop.setAttribute("aria-pressed", String(t))), this.uitleg && (this.uitleg.hidden = !(r && t), this.uitleg.textContent = "Het voorbeeld staat boven."), Z && this.contains(Z) && (Z.style.display = r && t ? "none" : "block"), requestAnimationFrame(this.pas);
	}
	pasHoogteAan() {
		if (!Z || !this.contains(Z) || Z.style.display === "none") return;
		let e = this.zijbalk(), t = Math.min(window.innerHeight, e ? e.getBoundingClientRect().bottom : window.innerHeight), n = Z.getBoundingClientRect().top;
		Z.style.height = `${Math.max(320, Math.floor(t - n - 4))}px`;
	}
	connectedCallback() {
		if (this.querySelector("iframe")) {
			this.toon();
			return;
		}
		if (!M) {
			this.innerHTML = "<p style=\"padding:12px\">Het adres van de Office Assistent is niet ingesteld. Vraag de beheerder: <code>occ config:app:set officeassistent basis --value=https://oa.…</code></p>";
			return;
		}
		let e = document.createElement("div");
		e.className = "oa-wissel", this.uitleg = document.createElement("span"), this.knop = document.createElement("button"), this.knop.type = "button", this.knop.title = "Wissel tussen het voorbeeld van het bestand en de assistent", this.knop.addEventListener("click", () => {
			be(!ye()), this.toon();
		}), e.append(this.uitleg, this.knop);
		let t = document.createElement("iframe");
		t.src = `${M}/verkenner#${new URLSearchParams({
			brug: "bericht",
			ouder: location.origin,
			...Y ? { module: Y } : {}
		})}`, t.title = "Office Assistent", t.allow = "clipboard-write", t.style.height = "calc(100vh - 220px)", this.append(e, t), Z = t, window.addEventListener("resize", this.pas);
		let n = this.zijbalk();
		if (n && "ResizeObserver" in window) {
			this.waarnemer = new ResizeObserver(() => this.toon());
			let e = n.querySelector(".app-sidebar-header");
			e && this.waarnemer.observe(e), this.waarnemer.observe(n);
		}
		this.toon();
	}
	disconnectedCallback() {
		Z && this.contains(Z) && (Z = null), this.zijbalk()?.classList.remove(Q), document.querySelector(".app-sidebar")?.classList.remove(Q), window.removeEventListener("resize", this.pas), this.waarnemer?.disconnect(), this.waarnemer = null;
	}
};
w({
	id: j,
	displayName: "Assistent",
	iconSvgInline: P,
	order: 5,
	tagName: "officeassistent-zijbalk",
	enabled: ({ node: e }) => e.type === _.Folder || K.test(e.basename),
	async onInit() {
		customElements.get("officeassistent-zijbalk") || customElements.define("officeassistent-zijbalk", xe);
	}
});
function $(e, t) {
	Y = t, X = e.length > 1 ? e : [];
	let n = oe(), r = e[0];
	n.isOpen && n.node?.source === r.source ? (n.setActiveTab(j), _e(r, X)) : n.open(r, j);
}
var Se = (e) => e.length > 0 && e.every((e) => e.type === _.Folder || K.test(e.basename));
g({
	id: "officeassistent",
	displayName: () => "Office Assistent",
	iconSvgInline: () => P,
	enabled: ({ nodes: e }) => !!M && Se(e),
	order: 25,
	exec: async () => null
});
for (let [e, t, n] of [
	[
		"officeassistent-openen",
		"Assistent openen",
		null
	],
	[
		"officeassistent-meta",
		"Metadateren",
		"meta"
	],
	[
		"officeassistent-clas",
		"Classificeren",
		"clas"
	],
	[
		"officeassistent-flow",
		"Workflow",
		"flow"
	]
]) g({
	id: e,
	parent: "officeassistent",
	displayName: () => t,
	iconSvgInline: () => P,
	enabled: ({ nodes: e }) => !!M && Se(e),
	exec: async ({ nodes: e }) => ($(e, n), null),
	execBatch: async ({ nodes: e }) => ($(e, n), e.map(() => null))
});
g({
	id: "officeassistent-tekens",
	displayName: () => "Office Assistent",
	title: ({ nodes: e }) => k(e[0]).map((e) => e.uitleg).join(" · "),
	iconSvgInline: () => P,
	enabled: ({ nodes: e }) => e.length === 1 && k(e[0]).length > 0,
	async renderInline({ nodes: e }) {
		let t = k(e[0]);
		if (!t.length) return null;
		let n = document.createElement("span");
		n.className = "officeassistent-tekens", n.style.cssText = "display:inline-flex;gap:2px;align-items:center;margin-inline-end:6px", n.title = t.map((e) => e.uitleg).join("\n"), n.style.cursor = "pointer", n.addEventListener("click", (t) => {
			t.stopPropagation(), $([e[0]], null);
		});
		for (let e of t) {
			let t = document.createElement("span");
			t.innerHTML = E[e.kenmerk], t.style.cssText = "display:inline-flex;width:16px;height:16px", t.setAttribute("aria-label", e.uitleg), t.setAttribute("role", "img"), n.append(t);
		}
		return n;
	},
	exec: async ({ nodes: e }) => ($(e, null), null),
	order: -50
});
