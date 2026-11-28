import { MediaStatus } from '@server/constants/media';
import Media from '@server/entity/Media';
import { DbAwareColumn, resolveDbType } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity()
@Unique(['media', 'hardcoverEditionId'])
class Edition {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column()
  public hardcoverEditionId: number;

  @Column({ type: 'varchar' })
  public format: 'audiobook' | 'ebook';

  @Column({ type: 'int', default: MediaStatus.UNKNOWN })
  public status: MediaStatus;

  @Column({ nullable: true, type: 'int' })
  public externalServiceId?: number | null;

  @Column({ nullable: true, type: 'int' })
  public serviceId?: number | null;

  @Column({ nullable: true, type: 'varchar' })
  public ratingKey?: string | null;

  @Column({ nullable: true, type: 'int' })
  public kavitaSeriesId?: number | null;

  @ManyToOne(() => Media, (media) => media.editions, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @Index()
  public media: Promise<Media>;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<Edition>) {
    Object.assign(this, init);
  }
}

export default Edition;
