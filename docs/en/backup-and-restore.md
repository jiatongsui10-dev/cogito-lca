# Backup and restore

Applies to version 0.17.0 and later.

## What the program does by itself

- **Daily backup.** Once a day, if something was changed since the last backup. The newest seven are kept, or the newest two for a database above 500 MB.
- **Backup before an import** into a database you have already worked in, if the database is not larger than 500 MB. The newest two are kept.
- **History.** Every change you save can be undone under **History**, without a backup. Undo the newest change first. An import cannot be undone there, which is why a backup is made before it.

A database that was only imported and never edited gets no daily backup. Keep its original file.

You can switch the daily backups and those before an import off in the backup window. If a backup does not work, for example because the disk is full, the log under **Tools** says so.

If the calculation service stops unexpectedly, the program starts it again and says so. Saved data and unsaved edits in the window stay. Start a calculation or import that was running again.

## Make a backup yourself

1. Open **Database** in the bar on the left.
2. Open **Manage** next to the database and choose **Backups**.
3. Choose **Back up now**.

Your own backups are never deleted by the program.

## Restore

1. Open the same window and choose **Open as a copy** next to the backup.
2. Give the copy a name. It opens as a database of its own, with its history.
3. Check it. The original is still there, unchanged.
4. If you no longer need the original, delete it under **Manage**, then rename the copy. Deleting a database also deletes its backups, so do this last.

A backup never overwrites the current database. A copy that was connected to a team repository is no longer connected.

## If a database does not open

- *Another program is using this database*: close the other window or program, then try again.
- *The database is damaged*: the start page of **Database** shows a button to its backups. Open the newest one as a copy.
- *Not enough free disk space*: a backup needs a little more space than the database itself. Nothing was changed.

## Protect against a lost computer

The backups are on the same disk as the databases. They help against mistakes and damaged files, not against a broken or stolen computer. For that:

- Use **Save as .zolca** under **Manage** from time to time, and keep the file on another disk or in your organisation's storage. Files attached to sources are not in it.
- Or close the program and copy its whole data folder. It holds everything: databases, attached files, history and backups.
- Work in a team also keeps every saved version in the shared folder or on the server.

On Windows the data folder is `%APPDATA%\Cogito LCA\data`. It stays when the program is updated or removed. If the variable `COGITO_LCA_DATA` is set, its folder is used instead. Databases are in `databases`, their backups in `backups`, one folder for each database.

**Licensed data:** a backup, a `.zolca` file and a copy of the data folder contain the background database. Store and share them only as its licence allows.

## Try it once

A backup is only worth something if it opens. Every few months, open the newest one as a copy, calculate a product system you know, compare the totals, and delete the copy.
