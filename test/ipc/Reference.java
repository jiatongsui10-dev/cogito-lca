import java.nio.file.*;
import org.openlca.core.database.*;import org.openlca.core.services.*;import org.openlca.ipc.Server;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// openLCA's own IPC server on a JSON-LD package, for compare.py: java -cp <olca-ipc and olca-core jars> Reference <package.zip> <port>
public class Reference{
  public static void main(String[] a)throws Exception{
    var db=Derby.createInMemory();
    try(var zip=ZipStore.open(Path.of(a[0]).toFile())){new JsonImport(zip,db).run();}
    var server=new Server(ServerConfig.defaultOf(db).withPort(Integer.parseInt(a[1])).get()).withDefaultHandlers();
    server.start();System.out.println("ready");Thread.sleep(Long.MAX_VALUE);
  }
}
