import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.model.*;import org.openlca.geo.lcia.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Calculates the factors of map.mjs with olca-core.
public class Geo{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);var out=new ArrayList<String>();
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();
      var places=db.getAll(Location.class).stream().filter(l->l.geodata!=null).toList();
      for(var way:GeoAggregation.values()){
        var setup=GeoFactorSetup.read(dir.resolve("setup.json").toFile(),db);for(var p:setup.properties)p.aggregation=way;
        for(var f:GeoFactorCalculator.of(db,setup,places).calculate())out.add(way.name()+"\t"+(f.location==null?"":f.location.refId)+"\t"+f.value);
      }
      Files.write(dir.resolve("theirs.tsv"),out);
    }
  }
}
