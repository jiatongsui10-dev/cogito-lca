import java.nio.file.*;import java.util.*;
import org.eclipse.jgit.lib.PersonIdent;
import org.openlca.core.database.*;import org.openlca.core.model.*;import org.openlca.core.model.Process;
import org.openlca.git.actions.*;import org.openlca.git.repo.ClientRepository;import org.openlca.jsonld.*;import org.openlca.jsonld.output.JsonExport;
// openLCA's own team code (olca-git) on a shared folder, for olca.mjs: OpenLca <shared folder> <own folder> get|edit
public class OpenLca{
  public static void main(String[] a)throws Exception{
    var own=Path.of(a[1]);var git=own.resolve("git").toFile();
    try(var db=new Derby(own.resolve("db").toFile())){
      if(!git.exists())GitInit.in(git).remoteUrl(Path.of(a[0]).toUri().toString()).run();
      try(var repo=new ClientRepository(git,db)){
        var who=new PersonIdent("Olga","olga@example.org");
        if(a[2].equals("edit")){
          var p=new ProcessDao(db).getForRefId(a[3]);p.description="Edited in openLCA";p.lastChange=System.currentTimeMillis();Version.incUpdate(p);p.exchanges.stream().filter(e->e.internalId==1).findFirst().get().amount*=2;db.update(p);
          var actor=Actor.of("Olga");actor.category=CategoryDao.sync(db,ModelType.ACTOR,"People: x","y");db.insert(actor);
          var f=new FlowDao(db).getForRefId(a[4]);f.category=CategoryDao.sync(db,ModelType.FLOW,"Moved");f.lastChange=System.currentTimeMillis();Version.incUpdate(f);db.update(f);
          repo.refresh();System.out.println("commit "+GitCommit.on(repo).as(who).withMessage("From openLCA").run());
          System.out.println("push "+GitPush.from(repo).run().status());return;
        }
        System.out.println("fetched "+GitFetch.to(repo).run().size());System.out.println("merge "+GitMerge.on(repo).as(who).run());
        var diffs=repo.diffs.find().withDatabase();System.out.println("unsaved "+diffs.size());for(var d:diffs)System.out.println("  "+d.diffType+" "+d.path);
        System.out.println("libraries "+repo.getLibraries()+" client "+repo.getInfo().repositoryClientVersion()+" schema "+repo.getInfo().schemaVersion());
        var zip=own.resolve("db.zip");Files.deleteIfExists(zip);try(var z=ZipStore.open(zip.toFile())){var ex=new JsonExport(db,z).withReferences(false);for(var t:ModelType.values())if(t!=ModelType.CATEGORY)for(var o:Daos.root(db,t).getAll())ex.write((RootEntity)o);}
      }
    }
  }
}
