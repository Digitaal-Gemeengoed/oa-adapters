import { n as e, t } from "./officeassistent-logger-Bkd5HdTN.mjs";
// node_modules/@nextcloud/files/dist/dav/davProperties.mjs
var n = [
	"d:getcontentlength",
	"d:getcontenttype",
	"d:getetag",
	"d:getlastmodified",
	"d:creationdate",
	"d:displayname",
	"d:quota-available-bytes",
	"d:resourcetype",
	"nc:has-preview",
	"nc:is-encrypted",
	"nc:mount-type",
	"oc:comments-unread",
	"oc:favorite",
	"oc:fileid",
	"oc:owner-display-name",
	"oc:owner-id",
	"oc:permissions",
	"oc:size",
	"nc:upload_time"
], r = {
	d: "DAV:",
	nc: "http://nextcloud.org/ns",
	oc: "http://owncloud.org/ns",
	ocs: "http://open-collaboration-services.org/ns"
};
function i(i, a = { nc: "http://nextcloud.org/ns" }) {
	e.davNamespaces ??= { ...r }, e.davProperties ??= [...n];
	let o = {
		...e.davNamespaces,
		...a
	};
	return e.davProperties.find((e) => e === i) ? (t.warn(`${i} already registered`, { prop: i }), !1) : i.startsWith("<") || i.split(":").length !== 2 ? (t.error(`${i} is not valid. See example: 'oc:fileid'`, { prop: i }), !1) : o[i.split(":")[0]] ? (e.davProperties.push(i), e.davNamespaces = o, !0) : (t.error(`${i} namespace unknown`, {
		prop: i,
		namespaces: o
	}), !1);
}
i("nc:metadata-oa-afdruk"), i("nc:metadata-oa-kenmerken");
