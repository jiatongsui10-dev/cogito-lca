"""A small client for Cogito LCA that needs no other package.

    from cogito_lca import lca
    for p in lca.list("Process"):
        print(p["name"])
    result = lca.calculate("My product system", "ReCiPe 2016", amount=1000)
    print(result.impacts())

lca.call(method, params) reaches every method of openLCA's IPC protocol. Scripts written for openLCA with the
package olca-ipc work as well: import olca_ipc; client = olca_ipc.Client(lca.port)
"""
import json
import os
import time
import urllib.request


class Error(Exception):
    pass


class Client:
    def __init__(self, port=None):
        self.port = int(port or os.environ.get("COGITO_LCA_PORT") or 8080)
        self._open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open

    def call(self, method, params=None):
        data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}).encode("utf-8")
        request = urllib.request.Request("http://127.0.0.1:%d/" % self.port, data, {"Content-Type": "application/json"})
        with self._open(request) as response:
            answer = json.load(response)
        if answer.get("error"):
            raise Error(answer["error"]["message"])
        return answer.get("result")

    def list(self, type):
        """Short descriptions of all data sets of a type, such as Process, Flow or ProductSystem."""
        return self.call("data/get/descriptors", {"@type": type})

    def get(self, type, name_or_id):
        """One whole data set, by its ID or its name."""
        try:
            return self.call("data/get", {"@type": type, "@id": name_or_id})
        except Error:
            return self.call("data/get", {"@type": type, "name": name_or_id})

    def save(self, data):
        """Saves a data set. This needs "Scripts may change the database" and can be undone in the change history."""
        return self.call("data/put", data)

    def ref(self, type, name_or_id):
        try:
            return self.call("data/get/descriptor", {"@type": type, "@id": name_or_id})
        except Error:
            return self.call("data/get/descriptor", {"@type": type, "name": name_or_id})

    def calculate(self, target, method=None, amount=None, allocation="USE_DEFAULT_ALLOCATION", parameters=None, costs=True, **more):
        """Calculates a product system or a process. parameters is a dict of names and values."""
        try:
            ref = self.ref("ProductSystem", target)
        except Error:
            ref = self.ref("Process", target)
        setup = dict(more, target=ref, allocation=allocation, withCosts=costs)
        if method:
            setup["impactMethod"] = self.ref("ImpactMethod", method)
        if amount is not None:
            setup["amount"] = amount
        if parameters:
            setup["parameters"] = [{"name": k, "value": v} for k, v in parameters.items()]
        return Result(self, self.call("result/calculate", setup))


class Result:
    def __init__(self, client, state):
        while not state.get("isReady"):
            if state.get("error"):
                raise Error(state["error"])
            time.sleep(0.1)
            state = client.call("result/state", {"@id": state["@id"]})
        self.client, self.id, self.warnings = client, state["@id"], state.get("warnings", [])

    def call(self, method, **params):
        return self.client.call("result/" + method, dict(params, **{"@id": self.id}))

    def impacts(self):
        """A dict of impact categories and their totals."""
        return {i["impactCategory"]["name"]: i["amount"] for i in self.call("total-impacts")}

    def flows(self):
        """A list of (name, folder, "input" or "output", amount)."""
        return [(f["enviFlow"]["flow"]["name"], f["enviFlow"]["flow"].get("category", ""), "input" if f["enviFlow"]["isInput"] else "output", f["amount"]) for f in self.call("total-flows")]

    def contributions(self, category):
        """A list of (process, amount) for one impact category, largest first."""
        ref = next((i for i in self.call("impact-categories") if category in (i["name"], i["@id"])), None)
        if not ref:
            raise Error("No impact category " + category)
        rows = [(c["techFlow"]["provider"]["name"], c["amount"]) for c in self.call("impact-contributions-of", impactCategory=ref)]
        return sorted(rows, key=lambda r: -abs(r[1]))


lca = Client()
