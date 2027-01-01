# Works with Cogito LCA through openLCA's own Python client (pip install olca-ipc): python client.py <port> <folder>
import sys, os
import olca_ipc as ipc
import olca_schema as o

client = ipc.Client(int(sys.argv[1]))
mass = client.get(o.FlowProperty, name="Mass")
group = client.get(o.UnitGroup, mass.unit_group.id)
kg = next(u for u in group.units if u.is_ref_unit)
steel, waste = o.new_product("Script steel", mass), o.new_waste("Script slag", mass)
co2 = o.new_elementary_flow("Script CO2", mass)
for f in (steel, waste, co2):
    assert client.put(f).id == f.id
p = o.new_process("Script steel making")
out = o.new_output(p, steel, 1000.0, kg)
out.is_quantitative_reference = True
o.new_input(p, steel, 50.0, kg)
o.new_output(p, co2, 1800.0, kg)
param = o.new_parameter("yield_", 0.9)
param.parameter_scope = o.ParameterScope.PROCESS_SCOPE
p.parameters = [param]
ref = client.put(p)
assert ref.name == "Script steel making" and ref.process_type == o.ProcessType.UNIT_PROCESS, ref
cat = o.new_impact_category("Script GWP")
cat.ref_unit = "kg CO2e"
cat.impact_factors = [o.ImpactFactor(flow=co2.to_ref(), value=1.0, unit=kg.to_ref(), flow_property=mass.to_ref())]
client.put(cat)
method = o.new_impact_method("Script method")
method.impact_categories = [cat.to_ref()]
client.put(method)
system = client.create_product_system(p, o.LinkingConfig(provider_linking=o.ProviderLinking.PREFER_DEFAULTS))
again = client.get(o.ProductSystem, system.id)
assert len(again.process_links) == 1, again.process_links
result = client.calculate(o.CalculationSetup(target=system, impact_method=method.to_ref(), amount=2.0))
result.wait_until_ready()
total = result.get_total_impacts()[0]
assert abs(total.amount - 2 * 1800 / 950) < 1e-9, total
assert total.impact_category.name == "Script GWP"
flows = result.get_total_flows()
assert [f.envi_flow.flow.name for f in flows] == ["Script CO2"] and not flows[0].envi_flow.is_input
root = result.get_tech_flows()[0]
assert result.get_demand().amount == 2.0 and abs(result.get_total_requirements_of(root).amount - 2.0) < 1e-9
tree = result.get_upstream_impacts_of(cat.to_ref(), [])
assert abs(tree[0].result - total.amount) < 1e-9
sankey = result.get_sankey_graph(o.SankeyRequest(impact_category=cat.to_ref()))
assert len(sankey.nodes) == 1
result.dispose()
path = os.path.join(sys.argv[2], "script.zip")
client.rpc_call("export/json-ld", {"path": path, "models": [{"@type": "Process", "@id": p.id}]})
assert os.path.getsize(path) > 500
assert client.delete(steel) is None  # still used
client.delete(client.get(o.ProductSystem, system.id))
assert client.get(o.ProductSystem, system.id) is None
print("Python client works,", len(client.get_descriptors(o.Process)), "processes")
